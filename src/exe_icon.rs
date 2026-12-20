//! The Windows shell reads the file's icon group, independently of WM_SETICON.
//! Only ever edit a disposable sibling copy of this Inventory executable.
use crate::{app_name::move_exe, APP_ICONS};
use image::GenericImageView;
use serde_json::{json, Value};
use std::{fs, io, os::windows::ffi::OsStrExt, path::Path, ptr};
use windows::{
    core::PCWSTR,
    Win32::UI::Shell::{BHID_SFUIObject, IExtractIconW, IShellItem, SHCreateItemFromParsingName},
};
use windows_sys::Win32::{
    Foundation::{FreeLibrary, HMODULE},
    System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
    System::LibraryLoader::{
        BeginUpdateResourceW, EndUpdateResourceW, FindResourceW, LoadLibraryExW, LoadResource,
        LockResource, SizeofResource, UpdateResourceW, LOAD_LIBRARY_AS_DATAFILE_EXCLUSIVE,
    },
    UI::{
        Shell::{
            SHChangeNotify, SHGetFileInfoW, SHUpdateImageW, SHCNE_ASSOCCHANGED, SHCNE_UPDATEDIR,
            SHCNE_UPDATEITEM, SHCNF_FLUSH, SHCNF_IDLIST, SHCNF_PATHW, SHFILEINFOW, SHGFI_SMALLICON,
            SHGFI_SYSICONINDEX,
        },
        WindowsAndMessaging::{RT_GROUP_ICON, RT_ICON},
    },
};

const SIZES: [u32; 7] = [16, 24, 32, 48, 64, 128, 256];

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

// Details and List use the system image list. Capture its existing slot
// before swapping files, even if Explorer later assigns the new file another.
#[derive(PartialEq)]
struct ShellIcon {
    location: [u16; 260],
    key: i32,
    flags: u32,
    slot: i32,
}

fn shell_icon(path: &Path) -> Option<ShellIcon> {
    let name = wide(path);
    let mut info = SHFILEINFOW::default();
    let mut icon = ShellIcon {
        location: [0; 260],
        key: 0,
        flags: 0,
        slot: 0,
    };
    // SAFETY: the path and output struct are valid for the call. No HICON
    // is requested. Only balance COM initializations made on this thread.
    unsafe {
        let init = CoInitializeEx(ptr::null(), COINIT_APARTMENTTHREADED as u32);
        let list = SHGetFileInfoW(
            name.as_ptr(),
            0,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_SYSICONINDEX | SHGFI_SMALLICON,
        );
        // For .exe files the shell often supplies a file-specific cache key
        // (GIL_NOTFILENAME), not the ordinal of the embedded icon group.
        let found = list != 0
            && info.iIcon >= 0
            && (|| -> windows::core::Result<()> {
                let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(name.as_ptr()), None)?;
                let extractor: IExtractIconW = item.BindToHandler(None, &BHID_SFUIObject)?;
                extractor.GetIconLocation(0, &mut icon.location, &mut icon.key, &mut icon.flags)
            })()
            .is_ok();
        if init >= 0 {
            CoUninitialize();
        }
        icon.slot = info.iIcon;
        (found && icon.location[0] != 0 && icon.location.contains(&0)).then_some(icon)
    }
}

fn notify(path: &Path, previous: Option<ShellIcon>, committed: bool) {
    let name = wide(path);
    // The replacement can have a different key even at an identical path.
    let current = shell_icon(path);
    // SAFETY: the terminated paths remain valid through each call. The shell
    // owns the slots; we only notify it to refresh the affected entries.
    unsafe {
        let init = CoInitializeEx(ptr::null(), COINIT_APARTMENTTHREADED as u32);
        for icon in previous
            .iter()
            .filter(|old| Some(*old) != current.as_ref())
            .chain(current.iter())
        {
            SHUpdateImageW(icon.location.as_ptr(), icon.key, icon.flags, icon.slot);
        }
        SHChangeNotify(
            SHCNE_UPDATEITEM as i32,
            SHCNF_PATHW | SHCNF_FLUSH,
            name.as_ptr().cast(),
            ptr::null(),
        );
        if let Some(parent) = path.parent() {
            SHChangeNotify(
                SHCNE_UPDATEDIR as i32,
                SHCNF_PATHW | SHCNF_FLUSH,
                wide(parent).as_ptr().cast(),
                ptr::null(),
            );
        }
        if committed && !cfg!(test) {
            // Explorer's Details/List views can keep the previous pixels for
            // the same EXE path even after processing SHUpdateImageW. Ask
            // the shell to invalidate its image cache after the file events
            // have been delivered. This event requires two null item IDs.
            SHChangeNotify(
                SHCNE_ASSOCCHANGED as i32,
                SHCNF_IDLIST | SHCNF_FLUSH,
                ptr::null(),
                ptr::null(),
            );
        }
        if init >= 0 {
            CoUninitialize();
        }
    }
}

// The default ICO already contains PNGs. Retain its hand-tuned sizes verbatim.
fn images(index: usize) -> io::Result<Vec<Vec<u8>>> {
    if index == 0 {
        let ico = include_bytes!("../assets/icon.ico");
        return Ok(ico[6..]
            .chunks_exact(16)
            .take(SIZES.len())
            .map(|entry| {
                let size = u32::from_le_bytes(entry[8..12].try_into().unwrap()) as usize;
                let start = u32::from_le_bytes(entry[12..16].try_into().unwrap()) as usize;
                ico[start..start + size].to_vec()
            })
            .collect());
    }
    let png = APP_ICONS[index].1;
    let source = image::load_from_memory(png).map_err(io::Error::other)?;
    SIZES
        .iter()
        .map(|&size| {
            if source.dimensions() == (size, size) {
                return Ok(png.to_vec());
            }
            let mut output = io::Cursor::new(Vec::new());
            source
                .resize_exact(size, size, image::imageops::FilterType::Lanczos3)
                .write_to(&mut output, image::ImageFormat::Png)
                .map_err(io::Error::other)?;
            Ok(output.into_inner())
        })
        .collect()
}

fn write_resources(path: &Path, frames: &[Vec<u8>]) -> io::Result<()> {
    // GRPICONDIR uses resource IDs in place of the file offsets in an ICO.
    let mut group = vec![0, 0, 1, 0, SIZES.len() as u8, 0];
    for (i, (&size, frame)) in SIZES.iter().zip(frames).enumerate() {
        group.extend([size as u8, size as u8, 0, 0, 1, 0, 32, 0]);
        group.extend((frame.len() as u32).to_le_bytes());
        group.extend(((i + 1) as u16).to_le_bytes());
    }
    let path = wide(path);
    // SAFETY: the path is terminated, IDs are MAKEINTRESOURCE values, and
    // buffers outlive the update. EndUpdateResource closes the handle once.
    unsafe {
        let handle = BeginUpdateResourceW(path.as_ptr(), 0);
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let write = |kind, id: usize, bytes: &[u8]| {
            // The MSVC resource compiler embeds assets/icon.ico as US English.
            if UpdateResourceW(
                handle,
                kind,
                id as *const u16,
                0x0409,
                bytes.as_ptr().cast(),
                bytes.len() as u32,
            ) == 0
            {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        };
        let result = frames
            .iter()
            .enumerate()
            .try_for_each(|(i, frame)| write(RT_ICON, i + 1, frame))
            .and_then(|_| write(RT_GROUP_ICON, 1, &group));
        let ok = EndUpdateResourceW(handle, result.is_err() as i32);
        result?;
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

// SAFETY: module must be a loaded resource module, or null for this process.
unsafe fn matches_frame(module: HMODULE, id: usize, expected: &[u8]) -> bool {
    let resource = FindResourceW(module, id as *const u16, RT_ICON);
    if resource.is_null() || SizeofResource(module, resource) as usize != expected.len() {
        return false;
    }
    let data = LoadResource(module, resource);
    if data.is_null() {
        return false;
    }
    let bytes = LockResource(data);
    !bytes.is_null() && std::slice::from_raw_parts(bytes.cast::<u8>(), expected.len()) == expected
}

fn verify(path: &Path, frames: &[Vec<u8>]) -> io::Result<()> {
    let path = wide(path);
    // SAFETY: map the staged file strictly as data, release it after comparison.
    unsafe {
        let module = LoadLibraryExW(
            path.as_ptr(),
            ptr::null_mut(),
            LOAD_LIBRARY_AS_DATAFILE_EXCLUSIVE,
        );
        if module.is_null() {
            return Err(io::Error::last_os_error());
        }
        let ok = frames
            .iter()
            .enumerate()
            .all(|(i, f)| matches_frame(module, i + 1, f));
        FreeLibrary(module);
        if !ok {
            return Err(io::Error::other("The new icon could not be verified."));
        }
    }
    Ok(())
}

pub fn sync_on_launch(index: usize) -> io::Result<()> {
    let expected = if index == 0 {
        images(0)?.pop().unwrap()
    } else {
        APP_ICONS[index].1.to_vec()
    };
    // SAFETY: null selects the current executable image, which remains mapped.
    if unsafe { matches_frame(ptr::null_mut(), SIZES.len(), &expected) } {
        return Ok(());
    }
    replace(&std::env::current_exe()?, index, || json!({"ok":true}))?;
    Ok(())
}

pub fn apply(current: &Path, index: usize, save: impl FnOnce() -> Value) -> Value {
    replace(current, index, save).unwrap_or_else(|e| {
        json!({"ok":false,
        "error":format!("Could not change the .exe icon. {e}")})
    })
}

fn replace(current: &Path, index: usize, save: impl FnOnce() -> Value) -> io::Result<Value> {
    let dir = current
        .parent()
        .ok_or_else(|| io::Error::other("Missing app folder"))?;
    let work = tempfile::Builder::new()
        .prefix(".inventory-icon-")
        .tempdir_in(dir)?;
    let staged = work.path().join("new.exe");
    let old = work.path().join("original.exe");
    let frames = images(index)?;
    fs::copy(current, &staged)?;
    write_resources(&staged, &frames)?;
    verify(&staged, &frames)?;

    // Windows permits a running file to be renamed, but not overwritten.
    // Never overwrite a conflicting file, even on rollback.
    let previous = shell_icon(current);
    move_exe(current, &old)?;
    let result = move_exe(&staged, current).map(|()| save());
    let committed = matches!(&result, Ok(r) if r["ok"] == true);
    if !committed {
        let restored = if result.is_ok() {
            move_exe(current, &staged)
        } else {
            Ok(())
        }
        .and_then(|()| move_exe(&old, current));
        if let Err(e) = restored {
            let backup = work.keep();
            return Err(io::Error::other(format!(
                "Original saved in {}. {e}",
                backup.display()
            )));
        }
    }
    // The first swap may leave a mapped image until this process exits.
    // Keep the original if even the updater's deferred cleanup fails.
    if committed && fs::remove_file(&old).is_err() && self_replace::self_delete_at(&old).is_err() {
        let _ = work.keep();
    } else {
        // Finish staging cleanup before asking Explorer to redraw the folder.
        drop(work);
    }
    notify(current, previous, committed);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{env, process::Command};

    #[test]
    fn change_icon_of_running_inventory_copy() {
        let source = env::current_exe().unwrap();
        if let Some(dir) = env::var_os("INVENTORY_ICON_TEST_DIR") {
            assert_eq!(source, Path::new(&dir).join("Test.exe"));
            let renamed = source.with_file_name("Lab A.exe");
            move_exe(&source, &renamed).unwrap();
            let original = fs::read(&renamed).unwrap();
            let fail = replace(&renamed, 2, || json!({"ok":false})).unwrap();
            assert_eq!(fail["ok"], false);
            assert_eq!(original, fs::read(&renamed).unwrap());
            for index in [3, 1, 0, 2] {
                let result = replace(&renamed, index, || json!({"ok":true})).unwrap();
                assert_eq!(result["ok"], true);
                verify(&renamed, &images(index).unwrap()).unwrap();
            }
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let copy = dir.path().join("Test.exe");
        fs::copy(source, &copy).unwrap();
        let status = Command::new(copy)
            .env("INVENTORY_ICON_TEST_DIR", dir.path())
            .args([
                "--exact",
                "exe_icon::tests::change_icon_of_running_inventory_copy",
                "--nocapture",
            ])
            .status()
            .unwrap();
        assert!(status.success());
        let renamed = dir.path().join("Lab A.exe");
        verify(&renamed, &images(2).unwrap()).unwrap();
        assert!(Command::new(renamed)
            .args(["--exact", "bundled_icons_load_for_windows_and_settings"])
            .status()
            .unwrap()
            .success());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
