//! Rename only the executable that started this session, in its own directory.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn file_name(name: &str) -> Result<String, &'static str> {
    let stem = name.trim();
    let stem = stem
        .get(stem.len().saturating_sub(4)..)
        .filter(|suffix| suffix.eq_ignore_ascii_case(".exe"))
        .map_or(stem, |_| &stem[..stem.len() - 4]);
    if stem.is_empty()
        || stem.encode_utf16().count() > 60
        || stem.ends_with(['.', ' '])
        || stem
            .chars()
            .any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
    {
        return Err(
            "Choose a valid Windows file name without a trailing dot or special characters.",
        );
    }
    let device = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let port = device
        .strip_prefix("COM")
        .or_else(|| device.strip_prefix("LPT"));
    if matches!(
        device.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || port.is_some_and(|n| {
        matches!(
            n,
            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
        )
    }) {
        return Err("That name is reserved by Windows.");
    }
    Ok(format!("{stem}.exe"))
}

#[cfg(windows)]
pub(crate) fn move_exe(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (src, dst) = (wide(from), wide(to));
    // SAFETY: Both buffers are NUL-terminated and live through the call.
    // No REPLACE_EXISTING flag: a conflicting file must never be overwritten.
    if unsafe { MoveFileExW(src.as_ptr(), dst.as_ptr(), 0) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn move_exe(_: &Path, _: &Path) -> std::io::Result<()> {
    Err(std::io::Error::other(
        "Executable renaming requires Windows.",
    ))
}

pub(crate) fn rename_and_save(
    current: &mut PathBuf,
    data: Value,
    save: impl FnOnce(Value) -> Value,
) -> Value {
    let name = data
        .pointer("/settings/appName")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let filename = match file_name(name) {
        Ok(s) => s,
        Err(error) => return json!({"ok":false,"error":error}),
    };
    let target = current.with_file_name(&filename);
    if *current == target {
        return save(data);
    }
    if let Err(e) = move_exe(current, &target) {
        let error = if e.kind() == std::io::ErrorKind::AlreadyExists {
            format!("{filename} already exists. Choose another name.")
        } else {
            format!("Could not rename the application to {filename}. {e}")
        };
        return json!({"ok":false,"error":error});
    }
    let mut result = save(data);
    if result["ok"] == true {
        *current = target;
        result["renamed"] = json!(filename);
    } else if let Err(e) = move_exe(&target, current) {
        *current = target;
        result["error"] = json!(format!(
            "Save failed. The app is now {filename}. Could not restore its old name: {e}"
        ));
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_local_windows_names() {
        for bad in [
            "", ".exe", "..", "A.", "../B", r"C:\B", "X:Y", "a?b", "NUL.txt", "com1", "lpt²",
            "a\0b",
        ] {
            assert!(file_name(bad).is_err(), "{bad}");
        }
        assert_eq!(file_name(" Lab A ").unwrap(), "Lab A.exe");
        assert_eq!(file_name("Lab 3.EXE").unwrap(), "Lab 3.exe");
    }

    #[cfg(windows)]
    #[test]
    fn rename_running_copy_without_clobbering_files() {
        use std::{env, fs, process::Command};
        let original = env::current_exe().unwrap();
        let dir = env::temp_dir().join(format!("inventory-name-test-{}", std::process::id()));
        if let Some(child_dir) = env::var_os("INVENTORY_TEST_COPY") {
            assert_eq!(original, PathBuf::from(child_dir).join("Test.exe"));
            let mut path = original.clone();
            let data = |name: &str| json!({"settings":{"appName":name}});
            assert_eq!(
                rename_and_save(&mut path, data("Taken"), |_| panic!())["ok"],
                false
            );
            rename_and_save(&mut path, data("Failed"), |_| json!({"ok":false}));
            assert!(original.exists());
            assert!(!original.with_file_name("Failed.exe").exists());
            for name in ["Lab A", "LAB A", "Lab B"] {
                let result = rename_and_save(&mut path, data(name), |_| json!({"ok":true}));
                assert_eq!(result["ok"], true, "{result}");
                assert!(path.exists());
            }
            return;
        }
        fs::create_dir(&dir).unwrap();
        let copy = dir.join("Test.exe");
        fs::copy(original, &copy).unwrap();
        let taken = dir.join("Taken.exe");
        fs::write(&taken, b"keep").unwrap();
        let status = Command::new(&copy)
            .env("INVENTORY_TEST_COPY", &dir)
            .args([
                "--exact",
                "app_name::tests::rename_running_copy_without_clobbering_files",
            ])
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(fs::read(&taken).unwrap(), b"keep");
        fs::remove_file(taken).unwrap();
        fs::remove_file(dir.join("Lab B.exe")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
