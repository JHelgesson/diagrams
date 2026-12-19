use super::*;
use crate::features::projects::path_security::LIKEC4_CONFIG;

const SPECIFICATION: &str = "specification {
  element person {
    notation 'Användare'
    style {
      shape person
      color indigo
    }
  }

  element system {
    notation 'System i fokus'
  }

  element externalSystem {
    notation 'Externt system'
    style { color gray }
  }

  element mobileApp {
    notation 'Mobilapp'
    style {
      shape mobile
      color gray
    }
  }

  element webApp {
    notation 'Webbklient'
    style {
      shape browser
      color blue
    }
  }

  element service {
    notation 'Tjänst'
    style { color blue }
  }

  element apiAdapter {
    notation 'Inkommande API-adapter'
    style {
      shape component
      color blue
    }
  }

  element adapter {
    notation 'Utgående adapter'
    style {
      shape component
      color slate
    }
  }

  element useCase {
    notation 'Användningsfall'
    style { color indigo }
  }

  element port {
    notation 'Port'
    style { color slate }
  }

  element database {
    technology 'PostgreSQL'
    notation 'Databas'
    style {
      shape storage
      color blue
    }
  }
}
";
const MODEL: &str = "model {
  user = person 'Användare'
  identityProvider = externalSystem 'Identitetsleverantör'

  app = system 'Exempelsystem' {
    web = webApp 'Webbklient'
    api = service 'API' {
      endpoint = apiAdapter 'API för ärenden'
      readCases = useCase 'Hämta ärenden'
    }
    db = database 'Databas'
  }

  user -> app.web 'Använder'
  app.web -> app.api.endpoint 'Begär ärenden'
  app.api.endpoint -> identityProvider 'Verifierar identitet'
  app.api.endpoint -> app.api.readCases 'Hämtar ärenden'
  app.api.readCases -> app.db 'Läser'
}
";
const C1: &str = "views {
  view index {
    title 'C1 · Systemkontext'
    order 1
    include *
    autoLayout TopBottom
  }
}
";
const C2: &str = "views {
  view c2 of app {
    title 'C2 · Containrar'
    order 2
    include *
    autoLayout TopBottom
  }
}
";

fn model_config(folder: &Path) -> Result<Option<PathBuf>, ProjectError> {
    let mut config = None;
    for name in [LIKEC4_CONFIG, ".likec4.config.json", ".likec4rc"] {
        let path = folder.join(name);
        match entry_type(&path) {
            Ok(EntryType::File) if config.is_none() => config = Some(path),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
            _ => {
                return Err(ProjectError::invalid_path(
                    "Expected one regular LikeC4 configuration per model folder.",
                ))
            }
        }
    }
    Ok(config)
}

pub(super) fn nearest_model(root: &Path, folder: &Path) -> Result<Option<PathBuf>, ProjectError> {
    for parent in folder.ancestors().take_while(|p| p.starts_with(root)) {
        if let Some(config) = model_config(parent)? {
            return Ok(Some(config));
        }
    }
    Ok(None)
}

pub(super) fn collect_sources(folder: &Path, paths: &mut Vec<PathBuf>) -> Result<(), ProjectError> {
    for entry in read_directory(folder).map_err(|e| ProjectError::io("list LikeC4 sources", e))? {
        match entry.entry_type {
            EntryType::File if is_likec4_source(&entry.path) => paths.push(entry.path),
            EntryType::Directory
                if entry.name != ".git"
                    && entry.name != "node_modules"
                    && model_config(&entry.path)?.is_none() =>
            {
                collect_sources(&entry.path, paths)?;
            }
            _ => {}
        }
    }
    Ok(())
}

impl ProjectService {
    pub fn create_likec4_model(
        &self,
        project: &str,
        folder: &str,
        name: &str,
    ) -> Result<TreeNode, ProjectError> {
        validate_name(name, EntryKind::Folder)?;
        if matches!(name, ".git" | "node_modules") {
            return Err(ProjectError::invalid_name("Choose a different model name."));
        }
        let _lock = lock_project_write()?;
        let root = self.project_root(project)?;
        let parent = if folder.is_empty() {
            root.clone()
        } else {
            self.existing_entry(&root, folder, EntryKind::Folder)?
        };
        ensure_parent_contained(&root, &parent)?;
        if nearest_model(&root, &parent)?.is_some() {
            return Err(ProjectError::invalid_path(
                "Create a separate model outside the existing model folder.",
            ));
        }
        let dir = parent.join(name);
        let id = relative_path(&root, &dir)?.replace(['/', '.', '@', '#', ' '], "-");
        let config = serde_json::json!({
            "$schema":"https://likec4.dev/schemas/config.json",
            "name": if id == "default" {"default-model"} else {&id},
            "title":name
        });
        let mut identities = Identities::read(&root)?;
        // Only populate a new directory. Never reuse or remove a pre-existing folder.
        create_directory(&dir).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                ProjectError::new(
                    "alreadyExists",
                    "A file or folder with that name already exists.",
                )
            } else {
                ProjectError::io("create model folder", e)
            }
        })?;
        let initialize = || -> std::io::Result<()> {
            create_file(&dir.join(LIKEC4_CONFIG), &format!("{config:#}\n"))?;
            create_file(&dir.join("specification.c4"), SPECIFICATION)?;
            create_file(&dir.join("model.c4"), MODEL)?;
            create_directory(&dir.join("views"))?;
            create_file(&dir.join("views/c1.c4"), C1)?;
            create_file(&dir.join("views/c2.c4"), C2)
        };
        let initialized = initialize()
            .map_err(|error| ProjectError::io("initialize LikeC4 model", error))
            .and_then(|()| identities.register_new(&root, &dir, DocumentType::Model));
        if let Err(error) = initialized {
            let _ = remove_directory_all(&dir);
            return Err(error);
        }
        Ok(TreeNode {
            name: "model.c4".into(),
            path: relative_path(&root, &dir.join("model.c4"))?,
            kind: EntryKind::File,
            children: vec![],
        })
    }

    fn likec4_file(&self, root: &Path, path: &str) -> Result<PathBuf, ProjectError> {
        let file = self.existing_entry(root, path, EntryKind::File)?;
        if !is_likec4_source(&file) && !is_likec4_config(&file) {
            return Err(ProjectError::invalid_path(
                "Choose a LikeC4 source or configuration file.",
            ));
        }
        Ok(file)
    }

    pub fn read_likec4_model(
        &self,
        project: &str,
        path: &str,
    ) -> Result<Vec<ContextDocument>, ProjectError> {
        let root = self.project_root(project)?;
        let file = self.likec4_file(&root, path)?;
        // A loose file is self-contained. Only a config opts a folder into multi-file models.
        let mut paths = vec![];
        if let Some(config) = nearest_model(&root, file.parent().unwrap())? {
            let folder = config.parent().unwrap().to_owned();
            paths.push(config);
            collect_sources(&folder, &mut paths)?;
        }
        if paths.is_empty() {
            paths.push(file);
        }
        paths
            .into_iter()
            .map(|file| {
                Ok(ContextDocument {
                    path: relative_path(&root, &file)?,
                    source: read_text_file(&file)
                        .map_err(|e| ProjectError::io("read LikeC4 document", e))?,
                })
            })
            .collect()
    }

    pub fn write_likec4_file(
        &self,
        project: &str,
        path: &str,
        expected: &str,
        content: &str,
    ) -> Result<(), ProjectError> {
        let _lock = lock_project_write()?;
        let file = self.likec4_file(&self.project_root(project)?, path)?;
        let saved =
            read_text_file(&file).map_err(|e| ProjectError::io("read LikeC4 document", e))?;
        if saved == content {
            return Ok(());
        }
        if saved != expected {
            return Err(ProjectError::new(
                "modelChanged",
                "The file changed on disk. Keep your draft or reload the file.",
            ));
        }
        replace_text_file(&file, content).map_err(|e| ProjectError::io("save LikeC4 document", e))
    }
}
