use std::{fs::File, io};

#[cfg(unix)]
pub(crate) fn file_identity(file: &File) -> io::Result<String> {
    use std::{os::unix::fs::MetadataExt, time::UNIX_EPOCH};

    let metadata = file.metadata()?;
    let created = metadata
        .created()?
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    // The creation time distinguishes a new file from a deleted file whose inode is reused.
    Ok(format!(
        "{:x}-{:x}-{:x}",
        metadata.dev(),
        metadata.ino(),
        created.as_nanos()
    ))
}

#[cfg(windows)]
pub(crate) fn file_identity(file: &File) -> io::Result<String> {
    use std::{
        mem::{size_of, MaybeUninit},
        os::windows::{fs::MetadataExt, io::AsRawHandle},
    };
    use windows_sys::Win32::Storage::FileSystem::{
        FileIdInfo, GetFileInformationByHandleEx, FILE_ID_INFO,
    };

    let mut info = MaybeUninit::<FILE_ID_INFO>::uninit();
    // The handle remains open and Windows initializes the buffer on success.
    let success = unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileIdInfo,
            info.as_mut_ptr().cast(),
            size_of::<FILE_ID_INFO>() as u32,
        )
    };
    if success == 0 {
        return Err(io::Error::last_os_error());
    }
    let info = unsafe { info.assume_init() };
    let id = u128::from_le_bytes(info.FileId.Identifier);
    let created = file.metadata()?.creation_time();
    Ok(format!("{:x}-{id:x}-{created:x}", info.VolumeSerialNumber))
}

/// On Windows opening a directory handle requires FILE_FLAG_BACKUP_SEMANTICS.
pub(crate) fn path_identity(path: &std::path::Path) -> io::Result<String> {
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_BACKUP_SEMANTICS);
    }
    file_identity(&options.open(path)?)
}
