use super::{error::AiError, model::DiagramChatExchange};
use std::{
    fs::{self, File},
    io::{self, BufReader, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tempfile::NamedTempFile;

static HISTORY_WRITES: Mutex<()> = Mutex::new(());

pub(crate) struct ChatHistory {
    path: PathBuf,
}

impl ChatHistory {
    pub fn for_diagram(directory: &Path, diagram: &Path) -> Result<Self, AiError> {
        let key = File::open(diagram)
            .and_then(|file| file_identity(&file))
            .map_err(|error| history_error("identify the diagram", error))?;
        Ok(Self {
            path: directory.join(format!("{key}.json")),
        })
    }

    pub fn read(&self) -> Result<Vec<DiagramChatExchange>, AiError> {
        match File::open(&self.path) {
            Ok(file) => serde_json::from_reader(BufReader::new(file))
                .map_err(|error| history_error("read chat history", error)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(error) => Err(history_error("open chat history", error)),
        }
    }

    pub fn append(
        &self,
        exchange: DiagramChatExchange,
    ) -> Result<Vec<DiagramChatExchange>, AiError> {
        let _lock = HISTORY_WRITES
            .lock()
            .map_err(|error| history_error("lock chat history", error))?;
        let mut history = self.read()?;
        history.push(exchange);

        let directory = self.path.parent().expect("history file has a parent");
        fs::create_dir_all(directory)
            .map_err(|error| history_error("create chat directory", error))?;
        let mut file = NamedTempFile::new_in(directory)
            .map_err(|error| history_error("open a temporary chat history file", error))?;
        serde_json::to_writer(file.as_file_mut(), &history)
            .map_err(|error| history_error("serialize chat history", error))?;
        file.write_all(b"\n")
            .and_then(|()| file.as_file().sync_all())
            .map_err(|error| history_error("save chat history", error))?;
        file.persist(&self.path)
            .map_err(|error| history_error("replace chat history", error.error))?;
        Ok(history)
    }
}

fn history_error(action: &str, error: impl std::fmt::Display) -> AiError {
    AiError::new("chatHistoryError", format!("Could not {action}: {error}"))
}

#[cfg(unix)]
fn file_identity(file: &File) -> io::Result<String> {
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
fn file_identity(file: &File) -> io::Result<String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_follows_the_file_across_rename_move_and_edit() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let chat_directory = root.join("chat-history");
        let original = root.join("original.mmd");
        let source = "flowchart LR\nA --> B";
        fs::write(&original, source).unwrap();

        let history = ChatHistory::for_diagram(&chat_directory, &original).unwrap();
        assert!(history.read().unwrap().is_empty());
        assert!(!chat_directory.exists());
        let before = history
            .append(DiagramChatExchange {
                question: String::from("What happens after A?"),
                reply: String::from("B follows A."),
                source: source.to_owned(),
            })
            .unwrap();

        let subfolder = root.join("diagrams");
        fs::create_dir(&subfolder).unwrap();
        let renamed = subfolder.join("renamed.mmd");
        fs::rename(&original, &renamed).unwrap();
        fs::write(&renamed, "flowchart LR\nA --> C").unwrap();
        let reopened = ChatHistory::for_diagram(&chat_directory, &renamed).unwrap();
        assert_eq!(reopened.read().unwrap(), before);

        // A copy or a new file at the original path has its own conversation.
        fs::copy(&renamed, &original).unwrap();
        let copy = ChatHistory::for_diagram(&chat_directory, &original).unwrap();
        assert!(copy.read().unwrap().is_empty());
        assert_eq!(reopened.read().unwrap(), before);
    }
}
