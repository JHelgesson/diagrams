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

    let shared = service.create_context(project, "", "shared.MD").unwrap();
    let local = service
        .create_context(project, "Booking", "purpose.markdown")
        .unwrap();
    let unrelated = service
        .create_context(project, "Other", "decisions.md")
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
        )
        .unwrap();
    assert_eq!(docs.len(), 2);
    assert_eq!(docs[0].source, "# Shared vocabulary");
    assert_eq!(docs[1].source, "Externally revised");
    assert_eq!(
        service
            .context_documents(project, "Booking/booking.mmd", vec![unrelated.path])
            .unwrap_err()
            .code,
        "invalidPath"
    );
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
    service.create_context(project, "", "one.md").unwrap();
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
    service.create_context(project, "", "three.md").unwrap();
    let selection = &service.get_diagram_config(project).unwrap().context[""];
    assert!(selection.all_markdown);
    assert!(selection.files.is_empty());
    assert!(service
        .list_project_tree(project)
        .unwrap()
        .iter()
        .any(|entry| entry.name == "three.md"));
}
