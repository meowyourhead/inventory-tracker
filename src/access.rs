//! Inventory-specific settings policy, independent of restorable inventory records.
use crate::state::{write_json_atomic, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs, io,
    path::Path,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Security::{
        Cryptography::{
            BCryptDeriveKeyPBKDF2, BCryptGenRandom, BCRYPT_HMAC_SHA256_ALG_HANDLE,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        },
        GetLengthSid, GetTokenInformation, LookupAccountNameW, LookupAccountSidW, SidTypeUser,
        TokenUser, SECURITY_MAX_SID_SIZE, TOKEN_USER,
    },
    System::WindowsProgramming::GetUserNameW,
};

const SETTINGS: &[&str] = &[
    "name", "backup", "restore", "import", "delete", "order", "scope", "timeout", "updates",
    "history", "scanning",
];
const INITIAL: [u8; 32] = [
    144, 168, 103, 126, 63, 97, 109, 132, 142, 57, 110, 59, 136, 131, 23, 225, 211, 185, 184, 169,
    165, 2, 109, 101, 147, 23, 212, 197, 191, 193, 206, 234,
];

#[derive(Serialize, Deserialize)]
struct Policy {
    accounts: Vec<Account>,
    locked: Vec<String>,
    salt: [u8; 16],
    verifier: [u8; 32],
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            accounts: vec![],
            locked: SETTINGS[..8].iter().map(|s| s.to_string()).collect(),
            salt: [0; 16],
            verifier: INITIAL,
        }
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Account {
    name: String,
    sid: Vec<u8>,
}

impl Account {
    // Older self-registrations stored the username alone. Resolve by SID to
    // avoid confusing identically named accounts on different computers.
    fn display_name(&self) -> String {
        if self.name.contains('\\') {
            return self.name.clone();
        }
        let mut sid = [0u32; SECURITY_MAX_SID_SIZE as usize / 4];
        if self.sid.len() < 8
            || self.sid.len() > size_of_val(&sid)
            || self.sid[0] != 1
            || self.sid.len() != 8 + 4 * usize::from(self.sid[1])
        {
            return self.name.clone();
        }
        for (word, bytes) in sid.iter_mut().zip(self.sid.chunks_exact(4)) {
            *word = u32::from_ne_bytes(bytes.try_into().unwrap());
        }
        let mut name = [0u16; 257];
        let mut domain = [0u16; 257];
        let mut n = name.len() as u32;
        let mut d = domain.len() as u32;
        let mut kind = 0;
        // SAFETY: the SID size was checked against the aligned buffer and its
        // subauthority count. Both writable UTF-16 buffers have explicit bounds.
        unsafe {
            if LookupAccountSidW(
                std::ptr::null(),
                sid.as_mut_ptr().cast(),
                name.as_mut_ptr(),
                &mut n,
                domain.as_mut_ptr(),
                &mut d,
                &mut kind,
            ) != 0
                && d > 0
                && kind == SidTypeUser
            {
                return format!(
                    "{}\\{}",
                    String::from_utf16_lossy(&domain[..d as usize]),
                    String::from_utf16_lossy(&name[..n as usize])
                );
            }
        }
        self.name.clone()
    }
}

fn resolve_user(domain: &str, username: &str) -> Result<Account, String> {
    let (domain, username) = (domain.trim(), username.trim());
    if [domain, username].iter().any(|part| {
        part.is_empty()
            || part.encode_utf16().count() > 256
            || part.contains(['\\', '/', '@'])
            || part.chars().any(char::is_control)
    }) {
        return Err("Enter the domain and Windows username in separate fields.".into());
    }
    let name = format!("{domain}\\{username}");
    let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
    let mut sid = [0u32; (SECURITY_MAX_SID_SIZE as usize).div_ceil(4)];
    let mut sid_len = size_of_val(&sid) as u32;
    let mut authority = [0u16; 257];
    let mut len = authority.len() as u32;
    let mut kind = 0;
    // SAFETY: the name is terminated and the aligned SID and domain buffers
    // are sized in bytes and UTF-16 characters respectively.
    let ok = unsafe {
        LookupAccountNameW(
            std::ptr::null(),
            wide.as_ptr(),
            sid.as_mut_ptr().cast(),
            &mut sid_len,
            authority.as_mut_ptr(),
            &mut len,
            &mut kind,
        )
    };
    if ok == 0 {
        return Err(
            "Windows could not verify this user. Check the domain, username and domain connection."
                .into(),
        );
    }
    if kind != SidTypeUser || username.ends_with('$') {
        return Err("Choose an individual Windows user, not a group or computer.".into());
    }
    // SAFETY: successful lookup initialized a valid SID in the aligned buffer.
    let actual_len = unsafe { GetLengthSid(sid.as_mut_ptr().cast()) };
    Ok(Account {
        name,
        sid: sid
            .iter()
            .flat_map(|word| word.to_ne_bytes())
            .take(actual_len as usize)
            .collect(),
    })
}
fn identity() -> Option<Account> {
    static USER: OnceLock<Option<Account>> = OnceLock::new();
    USER.get_or_init(|| {
        let mut name = [0u16; 257];
        let mut len = name.len() as u32;
        let mut token = [0usize; 32];
        let mut used = 0;
        // SAFETY: -4 is the current process token pseudo-handle. The aligned output
        // buffer owns the returned TOKEN_USER and SID until the bytes are copied.
        unsafe {
            if GetUserNameW(name.as_mut_ptr(), &mut len) == 0
                || GetTokenInformation(
                    -4isize as _,
                    TokenUser,
                    token.as_mut_ptr().cast(),
                    size_of_val(&token) as u32,
                    &mut used,
                ) == 0
            {
                return None;
            }
            let sid = (*token.as_ptr().cast::<TOKEN_USER>()).User.Sid;
            Some(Account {
                name: String::from_utf16_lossy(&name[..len as usize - 1]),
                sid: std::slice::from_raw_parts(sid.cast::<u8>(), GetLengthSid(sid) as usize)
                    .to_vec(),
            })
        }
    })
    .clone()
}

fn derive(password: &str, salt: &[u8; 16]) -> Result<[u8; 32], String> {
    let mut out = [0; 32];
    // SAFETY: CNG reads the provided slices and writes exactly 32 bytes.
    let status = unsafe {
        BCryptDeriveKeyPBKDF2(
            BCRYPT_HMAC_SHA256_ALG_HANDLE,
            password.as_ptr(),
            password.len() as u32,
            salt.as_ptr(),
            16,
            600_000,
            out.as_mut_ptr(),
            32,
            0,
        )
    };
    if status < 0 {
        return Err("Password verification unavailable".into());
    }
    Ok(out)
}
impl Policy {
    fn load(path: &Path) -> io::Result<Self> {
        match fs::read(path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e),
        }
    }
    fn registered(&self, user: &Account) -> bool {
        self.accounts.iter().any(|a| a.sid == user.sid)
    }
    fn locked(&self, key: &str) -> bool {
        self.locked.iter().any(|s| s == key)
    }
    fn permits(&self, a: &Value, b: &Value) -> bool {
        let fields = [
            ("name", "/settings/appName", json!("")),
            ("backup", "/settings/backupDir", json!("")),
            ("order", "/settings/quickLogoutMode", json!("fefo")),
            ("scanning", "/settings/scanning", Value::Null),
            ("timeout", "/settings/preferences/idleWarnMin", json!(15)),
            ("timeout", "/settings/preferences/idleGraceMin", json!(15)),
            ("scope", "/settings/preferences/dataScope", json!("1y")),
            ("scope", "/settings/preferences/scopeFrom", json!("")),
            ("scope", "/settings/preferences/scopeTo", json!("")),
        ];
        for (key, path, default) in fields {
            if !self.locked(key) {
                continue;
            }
            let old = a.pointer(path).unwrap_or(&default);
            let new = b.pointer(path).unwrap_or(&default);
            if old != new
                && !(path.ends_with("dataScope")
                    && matches!(old.as_str(), Some("today" | "7d" | "1m"))
                    && new == "all")
            {
                return false;
            }
        }
        let cleared = |key: &str| {
            a[key].as_array().is_some_and(|v| !v.is_empty())
                && b[key].as_array().is_none_or(Vec::is_empty)
        };
        !(self.locked("delete")
            && (cleared("items") || cleared("transactions"))
            && b["items"].as_array().is_none_or(Vec::is_empty)
            && b["transactions"].as_array().is_none_or(Vec::is_empty))
    }
}

#[derive(Default)]
pub struct Access(Mutex<Session>);
#[derive(Default)]
struct Session {
    login: Option<([u8; 32], Instant)>,
    signed_out: bool,
    last_attempt: Option<Instant>,
}
impl Session {
    fn admin(&self, p: &Policy) -> bool {
        !self.signed_out
            && (self
                .login
                .is_some_and(|(v, t)| v == p.verifier && t.elapsed() < Duration::from_secs(900))
                || identity().is_some_and(|a| p.registered(&a)))
    }
}
pub fn denied() -> Value {
    json!({"ok":false,"error":"Admin access required. Sign in under Settings."})
}
impl AppState {
    fn policy_path(&self) -> std::path::PathBuf {
        self.data_dir.join("inventory.access.json")
    }
    pub fn restricted(&self, key: &str) -> bool {
        let session = self.access.0.lock().unwrap();
        Policy::load(&self.policy_path()).map_or(true, |p| p.locked(key) && !session.admin(&p))
    }
}
impl Access {
    pub fn permit_save(&self, state: &AppState, old: &Value, new: &Value) -> bool {
        let session = self.0.lock().unwrap();
        Policy::load(&state.policy_path()).is_ok_and(|p| session.admin(&p) || p.permits(old, new))
    }
    pub fn request(&self, state: &AppState, body: &[u8]) -> Value {
        let input: Value = serde_json::from_slice(body).unwrap_or_default();
        self.handle(&state.policy_path(), || state.owned(), input)
            .unwrap_or_else(|error| json!({"ok":false,"error":error}))
    }
    fn handle(
        &self,
        path: &Path,
        owned: impl FnOnce() -> bool,
        input: Value,
    ) -> Result<Value, String> {
        let mut user = identity().ok_or("Cannot identify Windows account")?;
        user.name = user.display_name();
        let mut session = self.0.lock().unwrap();
        let mut p = Policy::load(path).map_err(|_| "Cannot read inventory.access.json")?;
        let password = input["password"].as_str().unwrap_or("");
        if password.len() > 512 {
            return Err("Password is too long".into());
        }
        match input["action"].as_str().unwrap_or("status") {
            "status" => {}
            "logout" => {
                session.login = None;
                session.signed_out = true
            }
            "login" => {
                if session
                    .last_attempt
                    .is_some_and(|t| t.elapsed() < Duration::from_secs(1))
                {
                    return Err("Please wait a moment and retry".into());
                }
                session.last_attempt = Some(Instant::now());
                let candidate = derive(password, &p.salt)?;
                if candidate
                    .iter()
                    .zip(p.verifier)
                    .fold(0u8, |acc, (a, b)| acc | (a ^ b))
                    != 0
                {
                    return Err("Incorrect password".into());
                }
                session.login = Some((p.verifier, Instant::now()));
                session.signed_out = false;
            }
            action => {
                if !session.admin(&p) {
                    return Err("Sign in as an admin".into());
                }
                if !owned() {
                    return Err("Enable editing to manage access".into());
                }
                match action {
                    "add" | "addWindows" => {
                        let account = if action == "add" {
                            user.clone()
                        } else {
                            resolve_user(
                                input["domain"].as_str().unwrap_or_default(),
                                input["username"].as_str().unwrap_or_default(),
                            )?
                        };
                        if p.registered(&account) {
                            return Err("This Windows account is already an admin.".into());
                        }
                        p.accounts.push(account);
                    }
                    "remove" => {
                        let sid: Vec<u8> = serde_json::from_value(input["sid"].clone())
                            .map_err(|_| "Invalid account")?;
                        p.accounts.retain(|a| a.sid != sid)
                    }
                    "locks" => {
                        let keys: Vec<String> = serde_json::from_value(input["locked"].clone())
                            .map_err(|_| "Invalid permissions")?;
                        if keys.iter().any(|s| !SETTINGS.contains(&s.as_str())) {
                            return Err("Unknown permission".into());
                        }
                        p.locked = keys
                    }
                    "password" => {
                        if password.chars().count() < 10 {
                            return Err("Use at least 10 characters".into());
                        }
                        // SAFETY: system RNG fills the entire salt buffer.
                        if unsafe {
                            BCryptGenRandom(
                                std::ptr::null_mut(),
                                p.salt.as_mut_ptr(),
                                16,
                                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
                            )
                        } < 0
                        {
                            return Err("Password change unavailable".into());
                        }
                        p.verifier = derive(password, &p.salt)?;
                    }
                    _ => return Err("Invalid admin action".into()),
                }
                write_json_atomic(path, &serde_json::to_value(&p).map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
                if action == "password" {
                    session.login = Some((p.verifier, Instant::now()))
                }
            }
        }
        let admin = session.admin(&p);
        drop(session);
        let accounts: Vec<_> = p
            .accounts
            .iter()
            .filter(|_| admin)
            .map(|a| {
                json!({
                    "name":a.display_name(),"sid":a.sid,"current":a.sid==user.sid
                })
            })
            .collect();
        Ok(json!({
            "ok":true, "admin":admin, "user":user.name,
            "registered":p.registered(&user), "initial":p.verifier==INITIAL,
            "locked":p.locked, "accounts":accounts
        }))
    }
}
#[test]
fn named_windows_admin() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("inventory.access.json");
    let access = Access::default();
    let domain = std::env::var("USERDOMAIN").unwrap();
    let account = identity().unwrap();
    let add = json!({"action":"addWindows","domain":domain,"username":account.name});
    assert!(access.handle(&path, || true, add.clone()).is_err());
    access.0.lock().unwrap().login = Some((INITIAL, Instant::now()));
    assert!(access.handle(&path, || false, add.clone()).is_err());
    assert!(resolve_user("", "abc").is_err());
    assert!(resolve_user(&domain, "abc\\other").is_err());
    let state = access.handle(&path, || true, add.clone()).unwrap();
    assert_eq!(state["accounts"][0]["sid"], json!(account.sid));
    assert_eq!(
        state["accounts"][0]["name"],
        format!("{domain}\\{}", account.name)
    );
    assert!(access.handle(&path, || true, add).is_err());
    assert!(access
        .handle(&path, || true, json!({"action":"add"}))
        .is_err());
}

#[test]
fn admin_session_and_windows_registration() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("inventory.access.json");
    let access = Access::default();
    let run = |input| access.handle(&path, || true, input);
    assert_eq!(run(json!({})).unwrap()["admin"], false);
    assert!(run(json!({"action":"add"})).is_err());
    let password = std::env::var("INVENTORY_TEST_INITIAL_PASSWORD").unwrap_or_else(|_| {
        let p = Policy {
            verifier: derive("test admin password", &[0; 16]).unwrap(),
            ..Policy::default()
        };
        write_json_atomic(&path, &serde_json::to_value(p).unwrap()).unwrap();
        "test admin password".into()
    });
    assert_eq!(
        run(json!({"action":"login","password":password})).unwrap()["admin"],
        true
    );
    assert!(access
        .handle(&path, || false, json!({"action":"add"}))
        .is_err());
    assert_eq!(run(json!({"action":"add"})).unwrap()["registered"], true);
    assert!(run(json!({"action":"add"})).is_err());
    run(json!({"action":"locks","locked":["delete"]})).unwrap();
    run(json!({"action":"password","password":"sample replacement"})).unwrap();
    assert_eq!(run(json!({"action":"logout"})).unwrap()["admin"], false);
    let next = Access::default();
    let status = next.handle(&path, || false, json!({})).unwrap();
    assert_eq!(status["admin"], true);
    assert_eq!(status["locked"], json!(["delete"]));
    let account = identity().unwrap();
    assert_eq!(status["accounts"][0]["name"], account.display_name());
    assert!(account.display_name().contains('\\'));
    assert_eq!(status["user"], status["accounts"][0]["name"]);
    assert_eq!(
        next.handle(
            &path,
            || true,
            json!({"action":"remove","sid":status["accounts"][0]["sid"]})
        )
        .unwrap()["admin"],
        false
    );
    assert!(next
        .handle(
            &path,
            || true,
            json!({"action":"login","password":password})
        )
        .is_err());
    assert_eq!(
        Access::default()
            .handle(
                &path,
                || false,
                json!({"action":"login","password":"sample replacement"})
            )
            .unwrap()["admin"],
        true
    );
}

#[test]
fn scanning_lock_protects_defaults_and_reagent_rules() {
    let mut policy = Policy::default();
    let old = json!({"settings":{}});
    let defaults = json!({"settings":{"scanning":{"preferred":"01"}}});
    let mut rules = defaults.clone();
    rules["settings"]["scanning"]["profiles"] = json!({"a":{"source":"240"}});
    assert!(policy.permits(&old, &defaults));
    policy.locked.push("scanning".into());
    assert!(!policy.permits(&old, &defaults));
    assert!(!policy.permits(&defaults, &rules));
    assert!(policy.permits(&rules, &rules));
}

#[test]
fn permissions_keep_normal_work_available() {
    let mut p = Policy::default();
    let old = json!({"items":[1],"transactions":[],"settings":{}});
    let mut changed = json!({"items":[1],"transactions":[1],"settings":{"theme":"zzz","quickLogoutMode":"fefo","preferences":{"idleWarnMin":15}}});
    assert!(p.permits(&old, &changed));
    changed["settings"]["appName"] = json!("Renamed");
    assert!(!p.permits(&old, &changed));
    p.locked.retain(|s| s != "name");
    assert!(p.permits(&old, &changed));
    assert!(!p.permits(&old, &json!({"items":[],"transactions":[]})));
    assert!(identity().is_some());
    assert_ne!(derive("not the password", &p.salt).unwrap(), p.verifier);
}
