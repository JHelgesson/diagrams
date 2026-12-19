use super::{
    model::{CreateEntryRequest, EntryKind, RenameEntryRequest},
    service::ProjectService,
};
use crate::features::settings::model::{
    CommonDiagramConfigOverrides, DiagramConfigOverrides, DiagramTheme,
};
use std::fs;
use tempfile::TempDir;

fn service() -> (TempDir, ProjectService) {
    let temp = TempDir::new().unwrap();
    let trash = temp.path().join("trash");
    fs::create_dir(&trash).unwrap();
    let service = ProjectService::new_with_trash(temp.path().join("projects"), move |path| {
        let destination = trash.join(path.file_name().ok_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "entry has no file name")
        })?);
        fs::rename(path, destination)
    })
    .unwrap();
    (temp, service)
}

#[test]
fn creates_and_lists_projects_with_a_starter_diagram() {
    let (_temp, service) = service();
    let project = service.create_project("System Design").unwrap();
    assert_eq!(project.name, "System Design");
    assert!(service
        .read_diagram("System Design", "diagram.mmd")
        .unwrap()
        .contains("flowchart LR"));
    service
        .write_diagram("System Design", "diagram.mmd", "sequenceDiagram")
        .unwrap();
    assert_eq!(
        service
            .read_diagram("System Design", "diagram.mmd")
            .unwrap(),
        "sequenceDiagram"
    );
    assert_eq!(service.list_projects().unwrap(), vec![project]);
}

#[test]
fn rejects_duplicate_and_invalid_project_names() {
    let (_temp, service) = service();
    service.create_project("one").unwrap();
    assert_eq!(
        service.create_project("one").unwrap_err().code,
        "alreadyExists"
    );
    for name in ["", ".", "..", "../escape", "nested/name", " trailing"] {
        assert_eq!(
            service.create_project(name).unwrap_err().code,
            "invalidName"
        );
    }
}

#[test]
fn supports_nested_crud_and_directory_first_sorting() {
    let (temp, service) = service();
    service.create_project("project").unwrap();
    service
        .create_entry(
            "project",
            CreateEntryRequest {
                parent_path: String::new(),
                name: "z-folder".into(),
                kind: EntryKind::Folder,
                content: None,
            },
        )
        .unwrap();
    service
        .create_entry(
            "project",
            CreateEntryRequest {
                parent_path: "z-folder".into(),
                name: "nested.mmd".into(),
                kind: EntryKind::File,
                content: Some("flowchart LR\n  A --> B\n".into()),
            },
        )
        .unwrap();
    assert_eq!(
        service
            .read_diagram("project", "z-folder/nested.mmd")
            .unwrap(),
        "flowchart LR\n  A --> B\n"
    );
    service
        .create_entry(
            "project",
            CreateEntryRequest {
                parent_path: String::new(),
                name: "alpha.mmd".into(),
                kind: EntryKind::File,
                content: None,
            },
        )
        .unwrap();
    assert_eq!(
        service
            .create_entry(
                "project",
                CreateEntryRequest {
                    parent_path: String::new(),
                    name: "alpha.mmd".into(),
                    kind: EntryKind::File,
                    content: None,
                },
            )
            .unwrap_err()
            .code,
        "alreadyExists"
    );

    let tree = service.list_project_tree("project").unwrap();
    assert_eq!(tree[0].name, "z-folder");
    assert_eq!(tree[1].name, "alpha.mmd");
    assert_eq!(tree[2].name, "diagram.mmd");

    let renamed = service
        .rename_entry(
            "project",
            RenameEntryRequest {
                path: "z-folder/nested.mmd".into(),
                new_name: "renamed.mmd".into(),
                kind: EntryKind::File,
            },
        )
        .unwrap();
    assert_eq!(renamed, "z-folder/renamed.mmd");
    assert_eq!(
        service
            .rename_entry(
                "project",
                RenameEntryRequest {
                    path: "z-folder/renamed.mmd".into(),
                    new_name: "renamed.mmd".into(),
                    kind: EntryKind::File,
                },
            )
            .unwrap_err()
            .code,
        "alreadyExists"
    );
    service
        .move_entry_to_trash("project", "z-folder", EntryKind::Folder)
        .unwrap();
    assert!(temp.path().join("trash/z-folder").is_dir());
    assert_eq!(service.list_project_tree("project").unwrap().len(), 2);
}

#[test]
fn enforces_mmd_and_rejects_unsafe_paths() {
    let (_temp, service) = service();
    service.create_project("project").unwrap();
    let invalid_file = service.create_entry(
        "project",
        CreateEntryRequest {
            parent_path: String::new(),
            name: "notes.txt".into(),
            kind: EntryKind::File,
            content: None,
        },
    );
    assert_eq!(invalid_file.unwrap_err().code, "invalidName");
    for path in ["/tmp/file.mmd", "../file.mmd", "./diagram.mmd"] {
        assert_eq!(
            service.read_diagram("project", path).unwrap_err().code,
            "invalidPath"
        );
    }
}

#[cfg(unix)]
#[test]
fn rejects_symlink_entries() {
    use std::os::unix::fs::symlink;

    let (temp, service) = service();
    service.create_project("project").unwrap();
    let outside = temp.path().join("outside.mmd");
    fs::write(&outside, "flowchart LR").unwrap();
    symlink(outside, temp.path().join("projects/project/linked.mmd")).unwrap();

    assert_eq!(
        service
            .read_diagram("project", "linked.mmd")
            .unwrap_err()
            .code,
        "invalidPath"
    );
    assert_eq!(
        service.list_project_tree("project").unwrap_err().code,
        "invalidPath"
    );

    let inside = temp.path().join("projects/project/inside");
    fs::create_dir(&inside).unwrap();
    symlink(&inside, temp.path().join("projects/project/linked-folder")).unwrap();
    fs::write(inside.join("nested.mmd"), "flowchart LR").unwrap();
    assert_eq!(
        service
            .read_diagram("project", "linked-folder/nested.mmd")
            .unwrap_err()
            .code,
        "invalidPath"
    );
}

#[test]
fn saves_project_and_diagram_configuration() {
    let (temp, service) = service();
    service.create_project("project").unwrap();
    let defaults = DiagramConfigOverrides {
        common: Some(CommonDiagramConfigOverrides {
            theme: Some(DiagramTheme::Dark),
            ..Default::default()
        }),
        ..Default::default()
    };
    service
        .save_project_diagram_defaults("project", defaults.clone())
        .unwrap();
    service
        .save_diagram_overrides("project", "diagram.mmd", defaults.clone())
        .unwrap();

    let config = service.get_diagram_config("project").unwrap();
    assert_eq!(config.defaults, defaults);
    assert_eq!(config.diagrams.get("diagram.mmd"), Some(&defaults));
    assert!(temp
        .path()
        .join("projects/project/.kumi-diagrams.json")
        .exists());
    assert_eq!(service.list_project_tree("project").unwrap().len(), 1);
}

#[test]
fn remaps_and_clears_diagram_configuration_with_entries_moved_to_trash() {
    let (temp, service) = service();
    service.create_project("project").unwrap();
    service
        .create_entry(
            "project",
            CreateEntryRequest {
                parent_path: String::new(),
                name: "folder".into(),
                kind: EntryKind::Folder,
                content: None,
            },
        )
        .unwrap();
    service
        .create_entry(
            "project",
            CreateEntryRequest {
                parent_path: "folder".into(),
                name: "nested.mmd".into(),
                kind: EntryKind::File,
                content: None,
            },
        )
        .unwrap();
    service
        .save_diagram_overrides(
            "project",
            "folder/nested.mmd",
            DiagramConfigOverrides {
                common: Some(CommonDiagramConfigOverrides {
                    theme: Some(DiagramTheme::Forest),
                    ..Default::default()
                }),
                ..Default::default()
            },
        )
        .unwrap();
    service
        .rename_entry(
            "project",
            RenameEntryRequest {
                path: "folder".into(),
                new_name: "renamed".into(),
                kind: EntryKind::Folder,
            },
        )
        .unwrap();
    assert!(service
        .get_diagram_config("project")
        .unwrap()
        .diagrams
        .contains_key("renamed/nested.mmd"));

    service
        .move_entry_to_trash("project", "renamed", EntryKind::Folder)
        .unwrap();
    assert!(temp.path().join("trash/renamed").is_dir());
    assert!(service
        .get_diagram_config("project")
        .unwrap()
        .diagrams
        .is_empty());
}

#[test]
fn refuses_to_overwrite_invalid_project_configuration() {
    let (temp, service) = service();
    service.create_project("project").unwrap();
    let path = temp.path().join("projects/project/.kumi-diagrams.json");
    fs::write(&path, "{ invalid").unwrap();

    assert_eq!(
        service
            .save_project_diagram_defaults("project", Default::default())
            .unwrap_err()
            .code,
        "invalidConfig"
    );
    assert_eq!(fs::read_to_string(path).unwrap(), "{ invalid");
}

#[test]
fn context_respects_folder_ancestry_and_preserves_external_edits() {
    let (_temp, service) = service();
    let project = "Context";
    service.create_project(project).unwrap();
    for folder in ["Booking", "Other"] {
        service
            .create_entry(
                project,
                CreateEntryRequest {
                    parent_path: String::new(),
                    name: folder.into(),
                    kind: EntryKind::Folder,
                    content: None,
                },
            )
            .unwrap();
    }
    service
        .create_entry(
            project,
            CreateEntryRequest {
                parent_path: "Booking".into(),
                name: "booking.mmd".into(),
                kind: EntryKind::File,
                content: Some("flowchart LR\nA-->B".into()),
            },
        )
        .unwrap();

    let shared = service.create_context(project, "", "shared.MD", None).unwrap();
    let local = service
        .create_context(project, "Booking", "purpose.markdown", None)
        .unwrap();
    let unrelated = service
        .create_context(project, "Other", "decisions.md", None)
        .unwrap();
    service
        .write_context(project, &shared.path, "", "# Shared vocabulary")
        .unwrap();
    service
        .write_context(project, &local.path, "", "Externally revised")
        .unwrap();
    assert_eq!(
        service
            .write_context(project, &local.path, "", "Old proposal")
            .unwrap_err()
            .code,
        "contextChanged"
    );
    let docs = service
        .context_documents(
            project,
            "Booking/booking.mmd",
            vec![shared.path.clone(), local.path.clone(), local.path.clone()],
            vec![],
        )
        .unwrap();
    assert_eq!(docs.len(), 2);
    assert_eq!(docs[0].source, "# Shared vocabulary");
    assert_eq!(docs[1].source, "Externally revised");
    assert_eq!(
        service
            .context_documents(
                project,
                "Booking/booking.mmd",
                vec![unrelated.path.clone()],
                vec![]
            )
            .unwrap_err()
            .code,
        "invalidPath"
    );
    let explicitly_selected = service
        .context_documents(
            project,
            "Booking/booking.mmd",
            vec![shared.path.clone()],
            vec![unrelated.path.clone(), shared.path],
        )
        .unwrap();
    assert_eq!(explicitly_selected.len(), 2);
    assert_eq!(explicitly_selected[1].path, unrelated.path);
    assert!(service
        .context_documents(
            project,
            "Booking/booking.mmd",
            vec![],
            vec!["../secrets.md".into()]
        )
        .is_err());
    assert_eq!(
        service
            .read_context(project, "Booking/booking.mmd")
            .unwrap_err()
            .code,
        "invalidPath"
    );
}

#[test]
fn creating_and_renaming_context_keeps_the_folder_selection() {
    use super::model::ContextSelection;

    let (_temp, service) = service();
    let project = "Context";
    service.create_project(project).unwrap();
    service.create_context(project, "", "one.md", None).unwrap();
    service
        .rename_entry(
            project,
            RenameEntryRequest {
                path: "one.md".into(),
                new_name: "two.markdown".into(),
                kind: EntryKind::File,
            },
        )
        .unwrap();
    assert_eq!(
        service.get_diagram_config(project).unwrap().context[""].files,
        ["two.markdown"]
    );
    service
        .save_context_selection(
            project,
            "",
            ContextSelection {
                all_markdown: true,
                files: vec![],
            },
        )
        .unwrap();
    service.create_context(project, "", "three.md", None).unwrap();
    let selection = &service.get_diagram_config(project).unwrap().context[""];
    assert!(selection.all_markdown);
    assert!(selection.files.is_empty());
    assert!(service
        .list_project_tree(project)
        .unwrap()
        .iter()
        .any(|entry| entry.name == "three.md"));
}

#[test]
fn drawings_round_trip_in_subfolders_and_keep_history_across_writes_and_renames() {
    use super::versions::{VersionHistory, VersionReason};
    let (temp, service) = service();
    let project = "Design";
    service.create_project(project).unwrap();
    let empty = r#"{"type":"excalidraw","version":2,"elements":[]}"#;
    let edited = r#"{"type":"excalidraw","version":2,"elements":[{"type":"rectangle"}]}"#;
    for (parent, name, kind, content) in [
        ("", "UI", EntryKind::Folder, None),
        (
            "UI",
            "Flow.EXCALIDRAW",
            EntryKind::File,
            Some(empty.to_string()),
        ),
    ] {
        service
            .create_entry(
                project,
                CreateEntryRequest {
                    parent_path: parent.into(),
                    name: name.into(),
                    kind,
                    content,
                },
            )
            .unwrap();
    }
    let path = "UI/Flow.EXCALIDRAW";
    assert_eq!(
        service.list_project_tree(project).unwrap()[0].children[0].path,
        path
    );
    assert_eq!(service.read_diagram(project, path).unwrap(), empty);
    let history = |path| {
        VersionHistory::new(
            temp.path().join("snapshots"),
            service.visual_identity(project, path).unwrap().id,
        )
    };
    history(path)
        .checkpoint(empty.into(), VersionReason::Manual)
        .unwrap();
    assert!(service.write_diagram(project, path, "graph LR").is_err());
    assert!(service
        .write_drawing(project, "diagram.mmd", empty, edited)
        .is_err());
    assert!(service.write_drawing(project, path, empty, "{}").is_err());
    service.write_drawing(project, path, empty, edited).unwrap();
    assert_eq!(
        service
            .write_drawing(project, path, empty, empty)
            .unwrap_err()
            .code,
        "drawingChanged"
    );
    let rename = |name: &str| {
        service.rename_entry(
            project,
            RenameEntryRequest {
                path: path.into(),
                new_name: name.into(),
                kind: EntryKind::File,
            },
        )
    };
    assert!(rename("sketch.md").is_err());
    assert!(rename("sketch.mmd").is_err());
    let renamed = rename("sketch.excalidraw").unwrap();
    assert_eq!(service.read_diagram(project, &renamed).unwrap(), edited);
    assert_eq!(history(&renamed).read().unwrap()[0].source, empty);
    service
        .move_entry_to_trash(project, &renamed, EntryKind::File)
        .unwrap();
    assert!(service.list_project_tree(project).unwrap()[0]
        .children
        .is_empty());
}

#[test]
fn likec4_models_use_the_nearest_config_and_exclude_sibling_and_nested_models() {
    let (temp, service) = service();
    let project = "Design";
    service.create_project(project).unwrap();
    let root = temp.path().join("projects/Design");
    fs::create_dir(root.join("Work")).unwrap();
    let first = service
        .create_likec4_model(project, "Work", "Nuläge")
        .unwrap();
    let second = service
        .create_likec4_model(project, "Work", "Målbild")
        .unwrap();
    assert!(service
        .create_likec4_model(project, "Work/Nuläge/views", "Nested")
        .is_err());
    for name in ["outside.mmd", "notes.md", "canvas.excalidraw"] {
        assert!(service
            .create_entry(
                project,
                CreateEntryRequest {
                    parent_path: "Work/Nuläge/views".into(),
                    name: name.into(),
                    kind: EntryKind::File,
                    content: None
                }
            )
            .is_err());
    }
    assert!(service
        .create_context(project, "Work/Nuläge", "notes.md", None)
        .is_err());
    // Existing nested models imported from disk must still remain independent.
    service
        .create_likec4_model(project, "Work", "Alternative")
        .unwrap();
    fs::rename(
        root.join("Work/Alternative"),
        root.join("Work/Nuläge/Alternative"),
    )
    .unwrap();
    assert_eq!(first.path, "Work/Nuläge/model.c4");
    assert_eq!(
        service
            .create_likec4_model(project, "Work", "Nuläge")
            .unwrap_err()
            .code,
        "alreadyExists"
    );
    fs::write(root.join("Work/Nuläge/views/notes.md"), "private").unwrap();
    fs::write(root.join("Work/Nuläge/views/more.likec4"), "views {}").unwrap();
    let docs = service
        .read_likec4_model(project, "Work/Nuläge/views/c2.c4")
        .unwrap();
    assert_eq!(docs.len(), 6);
    assert!(docs.iter().all(|d| d.path.starts_with("Work/Nuläge/")
        && !d.path.contains("Alternative")
        && !d.path.ends_with(".md")));
    for path in [&second.path[..], "Work/Nuläge/Alternative/model.c4"] {
        assert_eq!(service.read_likec4_model(project, path).unwrap().len(), 5);
    }
    let old = &docs.iter().find(|f| f.path == first.path).unwrap().source;
    service
        .write_likec4_file(project, &first.path, old, "model {}")
        .unwrap();
    assert_eq!(
        service
            .write_likec4_file(project, &first.path, old, "stale")
            .unwrap_err()
            .code,
        "modelChanged"
    );
    assert_eq!(
        fs::read_to_string(root.join(&first.path)).unwrap(),
        "model {}"
    );
    assert!(service.read_likec4_model(project, "diagram.mmd").is_err());
    assert!(service
        .write_likec4_file(project, "Work/Nuläge/views/notes.md", "private", "changed")
        .is_err());
    assert!(service
        .create_likec4_model(project, "../escape", "A")
        .is_err());
    assert!(service
        .create_likec4_model(project, "Work", "../escape")
        .is_err());
    assert!(service
        .rename_entry(
            project,
            RenameEntryRequest {
                path: first.path.clone(),
                new_name: "oops.md".into(),
                kind: EntryKind::File
            }
        )
        .is_err());
    assert!(service
        .move_entry_to_trash(project, "Work/Nuläge/likec4.config.json", EntryKind::File)
        .is_err());
    let renamed = service
        .rename_entry(
            project,
            RenameEntryRequest {
                path: "Work/Nuläge".into(),
                new_name: "New".into(),
                kind: EntryKind::Folder,
            },
        )
        .unwrap();
    assert_eq!(
        service
            .read_likec4_model(project, &format!("{renamed}/model.c4"))
            .unwrap()
            .len(),
        6
    );
    service
        .move_entry_to_trash(project, &renamed, EntryKind::Folder)
        .unwrap();
    assert!(root.join("Work/Målbild/model.c4").is_file());
}

#[test]
fn likec4_models_can_be_created_at_the_root_and_loose_files_stay_separate() {
    let (temp, service) = service();
    service.create_project("Design").unwrap();
    let root = temp.path().join("projects/Design");
    fs::write(root.join("loose.c4"), "model {}").unwrap();
    let file = service
        .create_likec4_model("Design", "", "Architecture")
        .unwrap();
    assert_eq!(file.path, "Architecture/model.c4");
    let sources = service.read_likec4_model("Design", &file.path).unwrap();
    assert!(sources
        .iter()
        .any(|file| file.path == "Architecture/views/c1.c4" && file.source.contains("view index")));
    assert!(sources
        .iter()
        .any(|file| file.path == "Architecture/views/c2.c4"
            && file.source.contains("view c2 of app")));
    assert!(sources
        .iter()
        .any(|file| file.path == "Architecture/specification.c4"
            && file.source.contains("element apiAdapter")
            && !file.source.contains("proposed")));
    assert_eq!(
        service
            .read_likec4_model("Design", "loose.c4")
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        service.list_project_tree("Design").unwrap()[0]
            .children
            .len(),
        4
    );
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root.join("loose.c4"), root.join("Architecture/link.c4"))
            .unwrap();
        assert_eq!(
            service
                .read_likec4_model("Design", &file.path)
                .unwrap()
                .len(),
            5
        );
        assert!(service
            .read_likec4_model("Design", "Architecture/link.c4")
            .is_err());
    }
}
#[test]
fn model_proposals_restore_and_guard_the_whole_model() {
    use super::model::ModelEdit;
    let (temp, svc) = service();
    let config = "Arch/likec4.config.json";
    let project = "Design";
    svc.create_project(project).unwrap();
    svc.create_likec4_model(project, "", "Arch").unwrap();
    let storage = temp.path().join("snapshots");
    let base = svc.model_sources(project, config).unwrap();
    let mut next = base.clone();
    next.insert("model.c4".into(), "model {}".into());
    next.insert("systems/deep/new.c4".into(), "model {}".into());
    let apply = |sources| {
        svc.apply_model(
            project,
            config,
            storage.clone(),
            base.clone(),
            ModelEdit::Proposal { sources },
        )
    };
    for path in [
        "../other.c4",
        "/tmp/test.c4",
        "views/a.md",
        "a\\b.c4",
        "likec4.config.json",
        "node_modules/app.c4",
    ] {
        let mut bad = next.clone();
        bad.insert(path.into(), "bad".into());
        assert!(apply(bad).is_err());
    }
    let mut deleted = next.clone();
    deleted.remove("model.c4");
    assert!(apply(deleted).is_err());
    let dir = temp.path().join("projects/Design/Arch");
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(temp.path(), dir.join("external")).unwrap();
        let mut bad = next.clone();
        bad.insert("external/test.c4".into(), "bad".into());
        assert!(apply(bad).is_err());
    }
    fs::create_dir(dir.join("nested")).unwrap();
    fs::write(dir.join("nested/likec4.config.json"), "{}").unwrap();
    let mut bad = next.clone();
    bad.insert("nested/test.c4".into(), "bad".into());
    assert!(apply(bad).is_err());
    assert_eq!(svc.model_sources(project, config).unwrap(), base);
    apply(next.clone()).unwrap();
    assert_eq!(svc.model_sources(project, config).unwrap(), next);
    assert_eq!(apply(next.clone()).unwrap_err().code, "modelChanged");
    let versions = svc
        .model_versions(project, config, storage.clone(), false)
        .unwrap();
    assert_eq!(versions.len(), 1);
    fs::write(dir.join("notes.md"), "unrelated").unwrap();
    fs::rename(&dir, dir.with_file_name("Moved")).unwrap();
    let moved = "Moved/likec4.config.json";
    svc.apply_model(
        project,
        moved,
        storage.clone(),
        next,
        ModelEdit::Restore { id: versions[0].id },
    )
    .unwrap();
    assert_eq!(svc.model_sources(project, moved).unwrap(), base);
    assert_eq!(
        svc.model_versions(project, moved, storage, true)
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        fs::read_to_string(dir.with_file_name("Moved").join("notes.md")).unwrap(),
        "unrelated"
    );
}

#[test]
fn model_changes_roll_back_prior_writes_on_late_collision() {
    use super::model::ModelEdit;
    let (temp, svc) = service();
    svc.create_project("Design").unwrap();
    svc.create_likec4_model("Design", "", "Arch").unwrap();
    let config = "Arch/likec4.config.json";
    let base = svc.model_sources("Design", config).unwrap();
    let mut sources = base.clone();
    sources.insert("model.c4".into(), "changed".into());
    sources.insert("z.c4".into(), "file".into());
    sources.insert("z.c4/a.c4".into(), "blocked".into());
    assert!(svc
        .apply_model(
            "Design",
            config,
            temp.path().join("history"),
            base.clone(),
            ModelEdit::Proposal { sources }
        )
        .is_err());
    assert_eq!(svc.model_sources("Design", config).unwrap(), base);
}
