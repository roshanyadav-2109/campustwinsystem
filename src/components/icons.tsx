// The product's older icon names (DashboardIcon, FeesIcon, ...), all drawn from the one approved set: Hugeicons, through
// src/ui/icon.tsx. New code: import { Icon } from "@/ui/icon". Not for the console, which has its own set.
import { Icon as Glyph, type GlyphName } from "@/ui/icon";

export type IconProps = { className?: string; size?: number; strokeWidth?: number; active?: boolean };
export type IconComponent = React.ComponentType<IconProps>;

// `active` (the thing it stands for is selected) draws a slightly heavier line
function make(name: string, glyph: GlyphName): IconComponent {
  function Icon({ className, size = 18, active }: IconProps) {
    return <Glyph name={glyph} size={size} className={className} weight={active ? 2.1 : undefined} />;
  }
  Icon.displayName = name;
  return Icon;
}

// ── Side menu ────────────────────────────────────────────────────────────────
export const DashboardIcon = make("DashboardIcon", "house");
export const BusIcon = make("BusIcon", "bus");
export const BusRidersIcon = make("BusRidersIcon", "users-three");
export const ProgressIcon = make("ProgressIcon", "chart-bar");
export const AttendanceIcon = make("AttendanceIcon", "user-check");
export const MarksIcon = make("MarksIcon", "exam");
export const StudentsIcon = make("StudentsIcon", "graduation-cap");
export const AnnounceIcon = make("AnnounceIcon", "bell");
export const CalendarIcon = make("CalendarIcon", "calendar-dots");
export const ReportIcon = make("ReportIcon", "file-text");
export const LeaveIcon = make("LeaveIcon", "calendar-minus");
export const FeedbackIcon = make("FeedbackIcon", "chat-text");
export const AllotmentIcon = make("AllotmentIcon", "chalkboard-teacher");
export const PromotionIcon = make("PromotionIcon", "arrow-circle-up");
export const ActivityIcon = make("ActivityIcon", "clock");

// ── Sign-in roles ────────────────────────────────────────────────────────────
export const RolePrincipalIcon = make("RolePrincipalIcon", "certificate");
export const RoleTeacherIcon = make("RoleTeacherIcon", "chalkboard-teacher");
export const RoleParentIcon = make("RoleParentIcon", "users");
export const RoleStudentIcon = make("RoleStudentIcon", "student");
export const RoleOfficeIcon = make("RoleOfficeIcon", "buildings");
export const RoleConductorIcon = make("RoleConductorIcon", "bus");
export const AwardIcon = RolePrincipalIcon;

// ── Buttons and small UI ─────────────────────────────────────────────────────
export const MenuIcon = make("MenuIcon", "list");
export const CloseIcon = make("CloseIcon", "x");
export const LogoutIcon = make("LogoutIcon", "sign-out");
export const LanguageIcon = make("LanguageIcon", "chat-text");
export const SearchIcon = make("SearchIcon", "magnifying-glass");
export const PlusIcon = make("PlusIcon", "plus");
export const CheckIcon = make("CheckIcon", "check");
export const AlertIcon = make("AlertIcon", "warning-circle");
export const ArrowRightIcon = make("ArrowRightIcon", "arrow-right");
export const ArrowUpRightIcon = make("ArrowUpRightIcon", "arrow-up");
export const ArrowDownRightIcon = make("ArrowDownRightIcon", "arrow-down");
export const ChartLineIcon = make("ChartLineIcon", "chart-bar");
export const ViewsIcon = make("ViewsIcon", "chart-bar");
export const NotebookIcon = make("NotebookIcon", "notebook");
export const FeesIcon = make("FeesIcon", "receipt");
export const LibraryIcon = make("LibraryIcon", "books");
export const HomeworkIcon = make("HomeworkIcon", "notebook");
export const AdmissionsIcon = make("AdmissionsIcon", "user-check");
export const StaffHrIcon = make("StaffHrIcon", "identification-card");
export const ManageIcon = make("ManageIcon", "gear");
export const PrintIcon = make("PrintIcon", "printer");
export const ExcelIcon = make("ExcelIcon", "file-text");
