import {
  BadgeDollarSign, Building2, CalendarDays, ClipboardList, FileHeart, FileText,
  FlaskConical, HeartPulse, ListChecks, Package, PawPrint, ShieldCheck,
  Stethoscope, Tag, Truck, UserRound, Users, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  "clipboard-list": ClipboardList, "shield-check": ShieldCheck, "file-text": FileText,
  "file-heart": FileHeart, "heart-pulse": HeartPulse, stethoscope: Stethoscope,
  "paw-print": PawPrint, users: Users, "user-round": UserRound,
  "calendar-days": CalendarDays, "list-checks": ListChecks, "badge-dollar-sign": BadgeDollarSign,
  package: Package, truck: Truck, "flask-conical": FlaskConical, "building-2": Building2, tag: Tag,
};

export function MetadataIcon({ code, className }: { code?: string; className?: string }) {
  const Icon = ICONS[code || ""] || ClipboardList;
  return <Icon className={cn("size-4", className)} aria-hidden="true" />;
}
