import type { TransferLinkRow } from "@/types/bindings/TransferLinkRow";
import type { TransferSide } from "@/types/bindings/TransferSide";
import type { AccountNeeded } from "@/types/bindings/AccountNeeded";
import type { ComponentProps, ReactNode, Ref } from "react";
import type { QueryKey } from "@tanstack/react-query";
import type { LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import type { Account } from "@/types/bindings/Account";
import type { BackupFile } from "@/types/bindings/BackupFile";
import type { Bill } from "@/types/bindings/Bill";
import type { BudgetMonth } from "@/types/bindings/BudgetMonth";
import type { NeedsBudget } from "@/types/bindings/NeedsBudget";
import type { BudgetPlan } from "@/types/bindings/BudgetPlan";
import type { PlanKind } from "@/types/bindings/PlanKind";
import type { UpdateBillRequest } from "@/types/bindings/UpdateBillRequest";
import type { Category } from "@/types/bindings/Category";
import type { CsvMapping } from "@/types/bindings/CsvMapping";
import type { CsvMappingNeeded } from "@/types/bindings/CsvMappingNeeded";
import type { ImportRecord } from "@/types/bindings/ImportRecord";
import type { ImportReview } from "@/types/bindings/ImportReview";
import type { ImportStep } from "@/types/bindings/ImportStep";
import type { ImportSummary } from "@/types/bindings/ImportSummary";
import type { Nickname } from "@/types/bindings/Nickname";
import type { NicknameRule } from "@/types/bindings/NicknameRule";
import type { RestoreSource } from "@/types/bindings/RestoreSource";
import type { ReviewGroup } from "@/types/bindings/ReviewGroup";
import type { RuleInput } from "@/types/bindings/RuleInput";
import type { Attachment } from "@/types/bindings/Attachment";
import type { InstalledModel } from "@/types/bindings/InstalledModel";
import type { RecommendedModel } from "@/types/bindings/RecommendedModel";
import type { Transaction } from "@/types/bindings/Transaction";
import type { TransactionQuery } from "@/types/bindings/TransactionQuery";
import type { TransactionSort } from "@/types/bindings/TransactionSort";
import type { CommandError } from "@/types/command";

export type QueryChange =
  | "accounts"
  | "accountDelete"
  | "budget"
  | "category"
  | "attachment"
  | "nickname"
  | "import"
  | "review"
  | "restore"
  | "security"
  | "csvLayouts"
  | "backups"
  | "ollama"
  | "download"
  | "job";

export type PageProps = { title: string; description: string; children: ReactNode };

export type CommandErrorAlertProps = {
  title: string;
  error: CommandError;
  onDismiss?: () => void;
  nextStep?: string;
};

export type InfoRowProps = { label: string; loading: boolean; children: ReactNode };

export type FieldErrors = Partial<Record<string, string>>;

export type TextFieldProps = ComponentProps<"input"> & {
  label: string;
  hint?: string;
  info?: string;
  error?: string;
  announce?: boolean;
  action?: ReactNode;
};

export type InfoHintProps = { label: string; id: string; children: ReactNode };

export type RecoveryCodesProps = { codes: string[]; onContinue: () => void };

export type SetupPageProps = { defaultOwner: string };

export type UndoRestoreProps = { onUndone: () => void };

export type GateScreenProps = { children: ReactNode };

export type AccountCardProps = {
  account: Account;
  onEdit: (account: Account) => void;
  onDelete: (account: Account, opener: HTMLElement) => void;
  onlyAccount: boolean;
};

export type AccountDeleteDialogProps = {
  account: Account;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type OwnerFieldProps = Omit<TextFieldProps, "label" | "value" | "onChange"> & {
  owners: string[];
  value: string;
  onValueChange: (value: string) => void;
};

export type AccountDialogProps = {
  editing: Account | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: { accountNumber: string };
  onSaved?: (account: Account) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

export type ImportDialogProps = {
  needed: AccountNeeded | null;
  busy: boolean;
  cancelling: boolean;
  onChoose: (accountId: number | null) => void;
  onContinue: (accountId: number) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type SecretValueProps = { value?: string };

export type SortHeaderProps = {
  column: TransactionSort;
  label: string;
  query: TransactionQuery;
  onSort: (column: TransactionSort) => void;
  className?: string;
};

export type TransactionFiltersProps = {
  query: TransactionQuery;
  range: { from: string; to: string };
  backwards: boolean;
  searchText: string;
  setSearchText: (text: string) => void;
  changeRange: (change: Partial<{ from: string; to: string }>) => void;
  filter: (change: Partial<TransactionQuery>) => void;
  sortBy: (column: TransactionSort) => void;
  clearFilters: () => void;
};

export type FilterSelectProps = {
  label: string;
  value: string;
  options: [string, string][];
  placeholder?: string;
  onChange: (value: string) => void;
};

export type ImportSummaryAlertProps = { summary: ImportSummary; movedTo?: string; onDismiss: () => void };

export type ImportListProps = { onReverted: (importId: number) => void };

export type BalanceFlagProps = { record: ImportRecord };

export type CsvMappingDraft = Omit<CsvMapping, "postedDate" | "description" | "amount"> & {
  postedDate: number | null;
  description: number | null;
  amountKind: "signed" | "split";
  amount: number | null;
  debit: number | null;
  credit: number | null;
};

export type CsvMappingColumn = Exclude<keyof CsvMappingDraft, "dateFormat" | "amountKind">;

export type CsvMappingFormProps = {
  headers: string[];
  value: CsvMappingDraft;
  onChange: (value: CsvMappingDraft, mapping: CsvMapping | null) => void;
  showRequired?: boolean;
};

export type CsvMappingDialogProps = {
  needed: CsvMappingNeeded;
  onStep: (step: ImportStep) => void;
  onCancel: () => void;
  cancelling: boolean;
  onCloseAutoFocus: (event: Event) => void;
};

export type PendingImportStep = Exclude<ImportStep, { step: "imported" }>;

export type DuplicateAnswer = "yes" | "no";

export type ImportCancelledProps = { fileName: string; onDismiss: () => void };

export type DuplicateReviewDialogProps = {
  review: ImportReview;
  onStep: (step: ImportStep) => void;
  onCancel: () => void;
  cancelling: boolean;
  onCloseAutoFocus: (event: Event) => void;
};

export type RestoreTarget = { source: RestoreSource; file: BackupFile };

export type NicknameRuleFieldsProps = {
  value: RuleInput;
  onChange: (rule: RuleInput) => void;
  error?: string;
};

export type RuleMatchCountProps = { rule: RuleInput };

export type RenameDialogProps = {
  transaction: Transaction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type CategorizeDialogProps = {
  transaction: Transaction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type NicknameDialogTarget =
  | { kind: "add" }
  | { kind: "rename"; nickname: Nickname }
  | { kind: "addRule"; nickname: Nickname }
  | { kind: "editRule"; nickname: Nickname; rule: NicknameRule };

export type NicknameFormDialogProps = {
  target: NicknameDialogTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type NicknameDeleteTarget = { nickname: Nickname; rule?: NicknameRule };

export type NicknameMatchesProps = { count: number; last: string | null };

export type NicknameMenuItem = {
  label: string;
  onSelect: (trigger: HTMLElement) => void;
  destructive?: boolean;
  disabledReason?: string;
};

export type NicknameRowMenuProps = { label: string; items: NicknameMenuItem[]; menuFor?: number };

export type CategorySelectProps = {
  uncategorizedLabel?: string;
  excludeId?: number;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  spendingOnly?: boolean;
  disabled?: boolean;
  defaultOpen?: boolean;
} & (
  | { allLabel?: undefined; value: number | null; onChange: (value: number | null) => void }
  | { allLabel: string; value: number | null | undefined; onChange: (value: number | null | undefined) => void }
);

export type ReviewCategoryCellProps = { row: Transaction; onChange: (categoryId: number | null) => void };

export type ReviewRowProps = {
  row: Transaction;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onSelectLike: () => void;
  onChange: (categoryId: number | null) => void;
};

export type ReviewGroupSectionProps = {
  group: ReviewGroup;
  selected: ReadonlySet<number>;
  count: number;
  more: number;
  changeError: CommandError | null;
  reviewError: CommandError | null;
  busy: boolean;
  saving: boolean;
  onSelect: (ids: number[], on: boolean) => void;
  onSelectLike: (row: Transaction) => void;
  onChangeRow: (row: Transaction, categoryId: number | null) => void;
  onDismissChange: () => void;
  onDismissReview: () => void;
  onShowMore: () => void;
  onLooksGood: () => void;
};

export type ReviewChangeVariables = { groupId: number; row: Transaction; categoryId: number | null };
export type ReviewLooksGoodVariables = { groupId: number; transactionIds: number[] };
export type ReviewBulkVariables = { transactionIds: number[]; categoryId: number };

export type CategoryFormProps = {
  editing: Category | null;
  onDone: () => void;
  locked: boolean;
  lockId: string;
};

export type CategoryRowProps = {
  category: Category;
  position: number;
  total: number;
  locked: boolean;
  lockId?: string;
  onEdit: (from: HTMLElement) => void;
  onDelete: (from: HTMLElement) => void;
};

export type CategoryDeleteDialogProps = {
  category: Category | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type TextSize = 90 | 100 | 115 | 130 | 150;

export type BuildIssue = { title: string; detail: string };

export type BuildIssuesDialogProps = { name: string; active: boolean; issues: BuildIssue[] };

export type SettingsTab = "appearance" | "data" | "ai" | "security" | "system";

export type SettingId =
  | "text-size"
  | "backups"
  | "csv-layouts"
  | "transfers"
  | "nicknames"
  | "ollama"
  | "model-builds"
  | "security"
  | "system";

export type TransactionsSearch = { from?: string; to?: string; uncategorized?: boolean };

export type TransactionsPageProps = { search?: TransactionsSearch };

export type SettingsSearch = { tab?: SettingsTab; setting?: SettingId };

export type TransferVerb = "Link" | "Unlink";

export type TransferChange = { verb: TransferVerb; id: number };

export type TransferFlow = NonNullable<TransactionQuery["flow"]>;

export type TransferPicks = Partial<Record<TransferFlow, Transaction>>;

export type TransferSearchFilters = { accountId?: number; description: string; amount: string; from: string; to: string };

export type TransferSideProps = { side: TransferSide };

export type TransferActionsProps = {
  row: TransferLinkRow;
  verbs: TransferVerb[];
  busy: boolean;
  onAction: (verb: TransferVerb) => void;
};

export type ReceiptModelPickerProps = { installed: InstalledModel[] };

export type RecommendedListProps = {
  models: RecommendedModel[];
  canDownload: boolean;
  busy: boolean;
  describedBy?: string;
  onAsk: (model: RecommendedModel, button: HTMLButtonElement) => void;
};

export type LineFill = { seq: number; replace: boolean; lines: Omit<LineDraft, "key">[] };

export type TransactionLinesProps = { row: Transaction; startSplit?: boolean; fills?: LineFill[]; onLineCount?: (count: number) => void };

export type AttachmentFill = { reading: string | null; hint: boolean; onFill: (attachment: Attachment) => void };

export type TransactionAttachmentsProps = { row: Transaction; fill?: AttachmentFill };

export type TransactionDetailsProps = { row: Transaction; startSplit?: boolean };

export type LoadedAttachment = { id: number; bytes?: ArrayBuffer; pages?: string[]; error?: unknown; pdfFailed?: boolean };

export type AttachmentThumbnailProps = { attachment: Attachment };

export type AttachmentViewerDialogProps = { attachment: Attachment | null; onClose: () => void };

export type LineDraft = { key: number; name: string; amount: string; categoryId: number | null };

export type CategoryPillProps = { name: string; needsReview?: boolean; className?: string };

export type PagePath = "/transactions" | "/budget" | "/review" | "/transfers" | "/nicknames" | "/categories" | "/accounts" | "/settings";

export type NavItem = { to: PagePath; label: string; icon: LucideIcon };

export type NavPage = NavItem & { count: number | null; name: string };

export type LogoLinkProps = { onClick?: () => void; children?: ReactNode };

export type NavRailProps = {
  items: readonly NavItem[];
  unreviewed: number;
  side: RailSide;
  paletteOpen: boolean;
  onOpenPalette?: () => void;
};

export type NavBarProps = Omit<NavRailProps, "side" | "paletteOpen"> & { side: BarSide };

export type NavBarItemProps = { page: NavPage; tooltipSide: BarSide };

export type NavTooltipProps = {
  text: string;
  side: SidebarPosition;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

export type PaletteButtonProps = { side: SidebarPosition; onClick: () => void };

export type UnreviewedBadgeProps = { count: number; className?: string };

export type NavPaneResizerProps = Pick<NavRailProps, "side">;

export type NavPaneDrag = { x: number; width: number };

export type PaletteAction = "import" | "categorize" | "recategorize" | "backup" | "addCategory" | "addNickname";

export type PaletteEntry = { label: string; to: LinkProps["to"]; search?: SettingsSearch; action?: PaletteAction };

export type CommandPaletteProps = {
  pages: NavRailProps["items"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export type PaletteListProps = { entries: PaletteEntry[]; onChoose: (entry: PaletteEntry) => void };

export type CategorizeActionsProps = { ledgerLoaded?: boolean };

export type RailSide = "left" | "right";

export type BarSide = "top" | "bottom";

export type SidebarPosition = RailSide | BarSide;

export type ColorPreset = { name: string; value: string };

export type ColorPreviewProps = { color: string };

export type CustomColorFormProps = { onClose: () => void };

export type CustomColorDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type BillDialogTarget = { month: string; owners: string[]; bill: Bill | null; categoryId?: number };

export type BillDialogProps = {
  target: BillDialogTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type NeedsBudgetDialogProps = {
  month: string;
  needsBudget: NeedsBudget;
  titleRef: Ref<HTMLHeadingElement>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddBill: (categoryId: number, opener: HTMLElement) => void;
  onCloseAutoFocus: (event: Event) => void;
};

export type NeedsBudgetRowProps = { label: ReactNode; cents: number; children: ReactNode };

export type BillFormProps = BillDialogTarget & { onClose: () => void };

export type BudgetTableProps = { budget: BudgetMonth; onEdit: (bill: Bill, opener: HTMLElement) => void; onFocusLost: () => void };

export type BillRowProps = Pick<BudgetTableProps, "onEdit" | "onFocusLost"> & { bill: Bill; owners: string[] };

export type AmountFieldProps = { label: string; cents: number; mutationKey?: QueryKey; onSave: (amount: string) => Promise<unknown> };

export type OwnersMenuProps = { owners: string[]; ticked: string[]; onChange: (ticked: string[]) => void };

export type PlanCardProps = { month: string; kind: PlanKind; plan: BudgetPlan };

export type BudgetSummaryProps = { budget: BudgetMonth };

export type SummaryAmountProps = { label: string; cents: number; plannedCents?: number };

export type BillChange = Pick<UpdateBillRequest, "billType" | "owner">;

export type BillCellProps = { bill: Bill };

export type OwnerCellProps = BillCellProps & { owners: string[] };

export type CellErrorProps = { id: string; error: CommandError | null; saved: boolean };

export type FormFieldProps = { id: string; label: string; error?: string; children: ReactNode };
