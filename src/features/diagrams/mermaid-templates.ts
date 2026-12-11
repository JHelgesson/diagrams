interface MermaidTemplate {
  label: string;
  source: string;
}

interface MermaidTemplateGroup {
  label: string;
  templates: MermaidTemplate[];
}

// Starter examples for the diagram types built into Mermaid 12.4.1.
export const mermaidTemplateGroups: MermaidTemplateGroup[] = [
  {
    label: "Process and interaction",
    templates: [
      { label: "Flowchart", source: `flowchart LR
  Start([Start]) --> Review{Ready?}
  Review -->|Yes| Done([Done])
  Review -->|No| Revise[Revise]
  Revise --> Review
` },
      { label: "Sequence diagram", source: `sequenceDiagram
  participant U as User
  participant S as Service
  U->>S: Submit request
  S-->>U: Confirm receipt
` },
      { label: "State diagram", source: `stateDiagram-v2
  [*] --> Draft
  Draft --> Published: Approve
  Published --> [*]
` },
      { label: "Swimlanes (beta)", source: `swimlane-beta LR
  subgraph Requester
    Submit[Submit request]
  end
  subgraph Reviewer
    Approve[Review request]
  end
  Submit --> Approve
` },
      { label: "Use case diagram (beta)", source: `usecase-beta
  direction LR
  actor Reader("Reader")
  systemBoundary "Library"
    Borrow("Borrow a book")
  end
  Reader --> Borrow
` },
      { label: "User journey", source: `journey
  title Booking a visit
  section Before the visit
    Find an available time: 4: Visitor
    Book the visit: 5: Visitor
` },
      { label: "Event modeling", source: `eventmodeling
  timeframe 01 ui BookingPage
  timeframe 02 command BookVisit
  timeframe 03 event VisitBooked
` },
      { label: "Agentflow", source: `agentflow LR
  flow editor["Editing agent"]
    draft["Read draft"]@{ shape: input }
    revise["Revise draft"]@{ shape: task }
    draft --> revise
  end
` },
    ],
  },
  {
    label: "Systems and structure",
    templates: [
      { label: "Class diagram", source: `classDiagram
  class Order {
    +String reference
    +submit()
  }
  class LineItem {
    +int quantity
  }
  Order "1" *-- "1..*" LineItem
` },
      { label: "Entity relationship diagram", source: `erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER {
    int id PK
    string name
  }
  ORDER {
    int id PK
    int customerId FK
  }
` },
      { label: "Architecture (beta)", source: `architecture-beta
  group platform(cloud)[Platform]
  service api(server)[API] in platform
  service store(database)[Storage] in platform
  api:R -- L:store
` },
      { label: "Block diagram", source: `block
  columns 2
  receive["Receive"] store["Store"]
  receive --> store
` },
      { label: "C4 context", source: `C4Context
  Person(reader, "Reader", "Borrows books")
  System(library, "Library portal", "Manages reservations")
  Rel(reader, library, "Reserves books")
` },
      { label: "Requirement diagram", source: `requirementDiagram
  requirement audit {
    id: 1
    text: Keep an audit trail
    risk: medium
    verifymethod: test
  }
  element logging {
    type: service
  }
  logging - satisfies -> audit
` },
      { label: "Packet diagram", source: `packet
  0-3: "Version"
  4-7: "Flags"
  8-15: "Length"
` },
      { label: "Tree view (beta)", source: `treeView-beta
  project/
    diagrams/
      overview.mmd
    notes.md
` },
      { label: "Mindmap", source: `mindmap
  root((Workshop))
    Preparation
      Invite participants
    Follow-up
      Share notes
` },
    ],
  },
  {
    label: "Planning and analysis",
    templates: [
      { label: "Gantt chart", source: `gantt
  title Release plan
  dateFormat YYYY-MM-DD
  section Preparation
  Draft   :draft, 2026-01-05, 3d
  Review  :after draft, 2d
` },
      { label: "Timeline", source: `timeline
  title Project milestones
  January : Kickoff
  February : Prototype
  March : Pilot
` },
      { label: "Kanban", source: `kanban
  todo[To do]
    brief[Write brief]
  doing[In progress]
    review[Review draft]
  done[Done]
    kickoff[Kickoff]
` },
      { label: "GitGraph", source: `gitGraph
  commit id: "Initial"
  branch feature
  checkout feature
  commit id: "Add change"
  checkout main
  merge feature
` },
      { label: "Ishikawa", source: `ishikawa
  Delayed delivery
  Planning
    Unclear priorities
  Process
    Manual handoff
` },
      { label: "Wardley map (beta)", source: `wardley-beta
  title Booking service
  anchor Visitor [0.95, 0.60]
  component Booking [0.70, 0.55]
  component Calendar [0.40, 0.85]
  Visitor -> Booking
  Booking -> Calendar
` },
      { label: "Cynefin (beta)", source: `cynefin-beta
  clear
    "Follow checklist"
  complicated
    "Ask a specialist"
  complex
    "Try a pilot"
  chaotic
    "Restore service"
` },
    ],
  },
  {
    label: "Charts",
    templates: [
      { label: "Pie chart", source: `pie title Weekly effort
  "Planning" : 20
  "Development" : 55
  "Review" : 25
` },
      { label: "XY chart", source: `xychart
  title "Requests per week"
  x-axis [W1, W2, W3, W4]
  y-axis "Requests" 0 --> 100
  bar [30, 45, 70, 62]
` },
      { label: "Quadrant chart", source: `quadrantChart
  title Prioritization
  x-axis Low effort --> High effort
  y-axis Low impact --> High impact
  Idea A: [0.2, 0.8]
  Idea B: [0.7, 0.4]
` },
      { label: "Radar chart (beta)", source: `radar-beta
  axis speed["Speed"], quality["Quality"], cost["Cost"]
  curve pilot["Pilot"]{4, 5, 3}
  max 5
` },
      { label: "Sankey", source: `sankey
Intake,Approved,70
Intake,Review,30
Review,Approved,15
Review,Rejected,15
` },
      { label: "Treemap", source: `treemap
  "Work"
    "Build": 55
    "Review": 30
    "Plan": 15
` },
      { label: "Venn diagram (beta)", source: `venn-beta
  set A["Design"]
  set B["Engineering"]
  union A,B["Prototype"]
` },
    ],
  },
  {
    label: "Grammar",
    templates: [
      { label: "Railroad · EBNF (beta)", source: `railroad-ebnf-beta
item = "item" [ ":" name ] ;
name = "a" | "b" ;
` },
      { label: "Railroad · ABNF (beta)", source: `railroad-abnf-beta
item = "item" [ ":" name ] ;
name = 1*ALPHA ;
` },
      { label: "Railroad · PEG (beta)", source: `railroad-peg-beta
Item <- "item" (":" Name)? ;
Name <- "a" / "b" ;
` },
      { label: "Railroad · Primitives (beta)", source: `railroad-beta
item = sequence(terminal("item"), optional(terminal(": name"))) ;
` },
    ],
  },
];
