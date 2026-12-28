export type ThemeName =
  | "auto"
  | "midnight"
  | "paper"
  | "blueprint"
  | "linear"
  | "terminal"
  | "catppuccin"
  | "nord"
  | "gruvbox"
  | "solarized"
  | "dracula"
  | "tokyo-night";

export type AccentColor =
  | "cyan"
  | "violet"
  | "emerald"
  | "amber"
  | "rose"
  | "blue"
  | "orange"
  | "slate";

/** A `comet` edge turns the motion engine on for its whole diagram. */
export type FlowStyle = "packet" | "dash" | "pulse" | "comet" | "solid";
/** When edges animate: all at once, or stage by stage in data-flow order. */
export type MotionMode = "parallel" | "cascade";
export type FlowSpeed = "slow" | "normal" | "fast";
export type LayoutDirection = "LR" | "TB";
export type LayoutMode = "architecture" | "sequence";
export type CurveStyle = "smooth" | "ortho" | "straight";

export interface DiagramGroup {
  id: string;
  label: string;
  color: AccentColor;
}

export interface DiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  icon: string;
  color: AccentColor;
  badge?: string;
  group?: string;
  pulse?: boolean;
  col?: number;
  row?: number;
  x?: number;
  y?: number;
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  flow: FlowStyle;
  speed?: FlowSpeed;
  color?: AccentColor;
  bidir?: boolean;
  packets?: number;
  curve?: CurveStyle;
}

export interface DiagramSpec {
  title?: string;
  subtitle?: string;
  mode?: LayoutMode;
  theme: ThemeName;
  direction: LayoutDirection;
  speed: FlowSpeed;
  /** Setting `motion` or `flow` turns the motion engine on; `parallel` if only `flow` is set. */
  motion?: MotionMode;
  /** Default flow for edges without their own. The parser has already applied it to `edges`. */
  flow?: FlowStyle;
  groups: DiagramGroup[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface ParseError {
  line: number;
  message: string;
}

/** Input construct that an importer skipped or could not convert faithfully. */
export interface ImportWarning extends ParseError {
  /** Offending input line, trimmed. */
  source?: string;
}

export interface ImportResult {
  /** Converted `.wp` DSL source. */
  source: string;
  warnings: ImportWarning[];
}

export interface ParseResult {
  spec: DiagramSpec;
  errors: ParseError[];
}

export interface LayoutNode {
  node: DiagramNode;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  titleLines?: string[];
  subLine?: string;
}

export interface LayoutGroup {
  group: DiagramGroup;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutEdge {
  edge: DiagramEdge;
  pathD: string;
  reversePathD: string;
  labelX: number;
  labelY: number;
  labelWidth?: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: AccentColor;
}

export interface LayoutResult {
  width: number;
  height: number;
  headerHeight: number;
  nodes: LayoutNode[];
  groups: LayoutGroup[];
  edges: LayoutEdge[];
  lifelines?: Array<{ actorId: string; x: number; startY: number; endY: number }>;
  stepX?: number;
  stepY?: number;
}

export interface RenderOptions {
  theme?: ThemeName;
  speedMultiplier?: number;
  paused?: boolean;
  showGrid?: boolean;
  includeWatermark?: boolean;
}

export interface ValidationIssue {
  severity: "error" | "warn";
  code: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  githubSafe: boolean;
  bytes: number;
  issues: ValidationIssue[];
}
