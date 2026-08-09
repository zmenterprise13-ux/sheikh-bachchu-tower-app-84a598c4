import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useLang } from "@/i18n/LangContext";
import { formatMoney } from "@/i18n/translations";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2, XCircle, Clock, Pencil } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { paymentErrorMessage } from "@/lib/paymentErrors";

type PR = {
  id: string;
  bill_id: string;
  flat_id: string;
  amount: number;
  method: string;
  reference: string | null;
  note: string | null;
  status: string;
  review_note: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  submitted_by: string | null;
  created_at: string;
  bills?: { month: string } | null;
  flats?: { flat_no: string; owner_name: string | null; owner_name_bn: string | null } | null;
};

type ProfileLite = { user_id: string; display_name: string | null; display_name_bn: string | null; phone: string | null };
type RoleRow = { user_id: string; role: string };

export default function AdminPaymentRequests() {
  const { t, lang } = useLang();
  const { user, role } = useAuth();
  const isAdmin = role === "admin";
  const canFinalApprove = role === "admin" || role === "manager";
  const isAccountant = role === "accountant";
  const [editing, setEditing] = useState<PR | null>(null);
  const [editAmount, setEditAmount] = useState<string>("");
  const [editSaving, setEditSaving] = useState(false);
  const [rows, setRows] = useState<PR[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending"|"reviewed"|"all"|"approved"|"rejected">("pending");
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Record<string, ProfileLite>>({});
  const [userRoles, setUserRoles] = useState<Record<string, string[]>>({});
  const [counts, setCounts] = useState<Record<string, number>>({ pending: 0, reviewed: 0, approved: 0, rejected: 0, all: 0 });

  const refreshCounts = async () => {
    const statuses = ["pending", "reviewed", "approved", "rejected"] as const;
    const results = await Promise.all([
      ...statuses.map(s => supabase.from("payment_requests").select("id", { count: "exact", head: true }).eq("status", s)),
      supabase.from("payment_requests").select("id", { count: "exact", head: true }),
    ]);
    const next: Record<string, number> = { pending: 0, reviewed: 0, approved: 0, rejected: 0, all: 0 };
    statuses.forEach((s, i) => { next[s] = results[i].count ?? 0; });
    next.all = results[statuses.length].count ?? 0;
    setCounts(next);
  };


  const refresh = async () => {
    setLoading(true);
    let q = supabase.from("payment_requests")
      .select("id, bill_id, flat_id, amount, method, reference, note, status, review_note, reviewed_at, reviewed_by, submitted_by, created_at, bills(month), flats(flat_no, owner_name, owner_name_bn)")
      .order("created_at", { ascending: false });
    if (filter !== "all") q = q.eq("status", filter);
    const { data, error } = await q;
    if (error) toast.error(error.message);
    const list = (data ?? []) as unknown as PR[];
    setRows(list);

    // Fetch profiles + roles for submitters + reviewers
    const ids = Array.from(new Set(list.flatMap(r => [r.submitted_by, r.reviewed_by]).filter(Boolean) as string[]));
    const missing = ids.filter(id => !profiles[id]);
    if (missing.length) {
      const [{ data: ps }, { data: rs }] = await Promise.all([
        supabase.from("profiles").select("user_id, display_name, display_name_bn, phone").in("user_id", missing),
        supabase.from("user_roles").select("user_id, role").in("user_id", missing),
      ]);
      if (ps?.length) {
        setProfiles(prev => {
          const next = { ...prev };
          ps.forEach((p: any) => { next[p.user_id] = p; });
          return next;
        });
      }
      if (rs?.length) {
        setUserRoles(prev => {
          const next = { ...prev };
          (rs as RoleRow[]).forEach(r => {
            next[r.user_id] = [...(next[r.user_id] ?? []), r.role];
          });
          return next;
        });
      }
    }
    setLoading(false);
    refreshCounts();
  };

  useEffect(() => { refresh(); }, [filter]);

  const roleLabel = (uid: string | null) => {
    if (!uid) return "";
    const list = userRoles[uid] ?? [];
    const pick = list.includes("admin") ? "admin"
      : list.includes("manager") ? "manager"
      : list.includes("accountant") ? "accountant"
      : list.includes("owner") ? "owner"
      : list.includes("tenant") ? "tenant" : "";
    if (!pick) return "";
    const map: Record<string, { en: string; bn: string }> = {
      admin: { en: "Admin", bn: "অ্যাডমিন" },
      manager: { en: "Manager", bn: "ম্যানেজার" },
      accountant: { en: "Accountant", bn: "অ্যাকাউন্ট্যান্ট" },
      owner: { en: "Owner", bn: "মালিক" },
      tenant: { en: "Tenant", bn: "ভাড়াটিয়া" },
    };
    return lang === "bn" ? map[pick].bn : map[pick].en;
  };

  const nameOf = (uid: string | null) => {
    if (!uid) return null;
    const p = profiles[uid];
    if (!p) return uid.slice(0, 8);
    const name = (lang === "bn" ? p.display_name_bn || p.display_name : p.display_name) || p.phone || uid.slice(0, 8);
    return name;
  };
  const nameWithRole = (uid: string | null) => {
    const n = nameOf(uid);
    if (!n) return null;
    const r = roleLabel(uid);
    return r ? `${n} (${r})` : n;
  };

  // Realtime: notify admin when a new payment request arrives or status changes
  useEffect(() => {
    const channel = supabase
      .channel("admin-payment-requests")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "payment_requests" },
        async (payload) => {
          const row: any = payload.new;
          // fetch flat info for nicer toast
          const { data: f } = await supabase
            .from("flats")
            .select("flat_no, owner_name, owner_name_bn")
            .eq("id", row.flat_id)
            .maybeSingle();
          const ownerLabel = f ? (lang === "bn" ? f.owner_name_bn || f.owner_name : f.owner_name) : null;
          const who = f ? `${lang === "bn" ? "ফ্ল্যাট" : "Flat"} ${f.flat_no}${ownerLabel ? " · " + ownerLabel : ""}` : "";
          toast.info(
            lang === "bn" ? "নতুন পেমেন্ট রিকোয়েস্ট" : "New payment request",
            { description: `${who} — ${formatMoney(Number(row.amount), lang)}` }
          );
          refresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "payment_requests" },
        () => refresh()
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [filter, lang]);

  const review = async (pr: PR, status: "reviewed"|"approved"|"rejected") => {
    if ((status === "approved" || status === "rejected") && !canFinalApprove) {
      toast.error(lang === "bn" ? "শুধু admin/manager চূড়ান্ত অনুমোদন দিতে পারে" : "Only admin/manager can finalize"); return;
    }
    if (status === "reviewed" && !isAccountant && !canFinalApprove) {
      toast.error(lang === "bn" ? "অনুমতি নেই" : "Not allowed"); return;
    }
    if (status === "rejected" && !(reviewNote[pr.id] || "").trim()) {
      toast.error(lang === "bn" ? "বাতিলের কারণ লিখুন" : "Reject reason required");
      return;
    }
    // Idempotency guard: only update if status is still what we read.
    // This prevents the same request from being approved/rejected twice
    // (e.g. two admins clicking at once, or a stale UI).
    if (pr.status === "approved" || pr.status === "rejected") {
      toast.error(lang === "bn" ? "এই রিকোয়েস্ট ইতিমধ্যে চূড়ান্ত করা হয়েছে" : "This request is already finalized");
      refresh();
      return;
    }
    const patch: any = {
      status,
      review_note: reviewNote[pr.id] || pr.review_note || null,
    };
    if (status !== "reviewed") patch.reviewed_by = user?.id;
    const { data: updated, error } = await supabase
      .from("payment_requests")
      .update(patch)
      .eq("id", pr.id)
      .eq("status", pr.status) // <-- only if still in expected state
      .select("id");
    if (error) { toast.error(paymentErrorMessage(error.message, lang)); return; }
    if (!updated || updated.length === 0) {
      toast.error(lang === "bn" ? "এই রিকোয়েস্ট ইতিমধ্যে আপডেট হয়েছে" : "This request was already updated by someone else");
      refresh();
      return;
    }
    toast.success(lang === "bn" ? "সম্পন্ন" : "Done");
    refresh();
  };

  const openEdit = (pr: PR) => {
    setEditing(pr);
    setEditAmount(String(pr.amount ?? ""));
  };

  const saveEdit = async () => {
    if (!editing) return;
    const amt = Number(editAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      toast.error(lang === "bn" ? "সঠিক অ্যামাউন্ট দিন" : "Enter a valid amount");
      return;
    }
    if (amt === Number(editing.amount)) { setEditing(null); return; }
    setEditSaving(true);
    const { error } = await supabase
      .from("payment_requests")
      .update({ amount: amt })
      .eq("id", editing.id)
      .eq("status", "approved");
    setEditSaving(false);
    if (error) { toast.error(paymentErrorMessage(error.message, lang)); return; }
    toast.success(lang === "bn" ? "অ্যামাউন্ট আপডেট হয়েছে" : "Amount updated");
    setEditing(null);
    refresh();
  };

  const statusLabel = (s: string) =>
    s === "approved" ? (lang === "bn" ? "অনুমোদিত" : "Approved")
    : s === "rejected" ? (lang === "bn" ? "প্রত্যাখ্যাত" : "Rejected")
    : s === "reviewed" ? (lang === "bn" ? "অ্যাকাউন্ট্যান্ট অনুমোদিত · অ্যাডমিন অপেক্ষায়" : "Accountant approved · awaiting admin")
    : (lang === "bn" ? "অপেক্ষমাণ" : "Pending");

  return (
    <AppShell>
     <TooltipProvider delayDuration={150}>
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">{t("paymentRequests")}</h1>
          <div className="flex gap-2 flex-wrap">
            <>

              {(["pending","reviewed","approved","rejected","all"] as const).map(f => {
                const label = f === "reviewed" ? (lang === "bn" ? "অ্যাডমিন অপেক্ষায়" : "Awaiting admin") : (t(f as any) || f);
                const n = counts[f] ?? 0;
                const nStr = lang === "bn" ? String(n).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[+d]) : String(n);
                const tip = `${label}: ${nStr}`;
                return (
                  <Tooltip key={f}>
                    <TooltipTrigger asChild>
                      <Button size="sm" variant={filter===f?"default":"outline"} onClick={()=>setFilter(f)}>
                        {label}
                        <span className="ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-muted px-1.5 text-[10px] font-semibold text-foreground">
                          {nStr}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{tip}</TooltipContent>
                  </Tooltip>
                );
              })}
            </>
          </div>
        </div>


        <div className="rounded-2xl bg-card border border-border shadow-soft divide-y divide-border">
          {loading && <div className="p-5 space-y-3">{Array.from({length:3}).map((_,i)=><Skeleton key={i} className="h-16"/>)}</div>}
          {!loading && rows.length === 0 && <div className="p-12 text-center text-muted-foreground">{t("noData")}</div>}
          {!loading && rows.map((pr) => (
            <div key={pr.id} className="p-5 space-y-3">
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted shrink-0">
                  {pr.status === "approved" ? <CheckCircle2 className="h-4 w-4 text-success"/> : pr.status === "rejected" ? <XCircle className="h-4 w-4 text-destructive"/> : pr.status === "reviewed" ? <CheckCircle2 className="h-4 w-4 text-primary"/> : <Clock className="h-4 w-4 text-warning"/>}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-foreground">
                    {t("flatNo")} {pr.flats?.flat_no ?? "-"} · {(lang === "bn" ? pr.flats?.owner_name_bn || pr.flats?.owner_name : pr.flats?.owner_name) ?? "-"}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {pr.bills?.month ?? "-"} · {t(pr.method as any) || pr.method}
                    {pr.reference && <> · Ref: {pr.reference}</>}
                    · {new Date(pr.created_at).toLocaleString()}
                  </div>
                  <div className="text-[11px] mt-0.5 font-medium">
                    {statusLabel(pr.status)}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    {pr.submitted_by && (
                      <span>
                        {lang === "bn" ? "পাঠিয়েছেন" : "Submitted by"}: <span className="font-medium text-foreground">{nameWithRole(pr.submitted_by)}</span>
                      </span>
                    )}
                    {pr.reviewed_by && (
                      <span>
                        {pr.status === "rejected"
                          ? (lang === "bn" ? "প্রত্যাখ্যান করেছেন" : "Rejected by")
                          : (lang === "bn" ? "অনুমোদন করেছেন" : "Approved by")}
                        : <span className="font-medium text-foreground">{nameWithRole(pr.reviewed_by)}</span>
                        {pr.reviewed_at && <> · {new Date(pr.reviewed_at).toLocaleString()}</>}
                      </span>
                    )}
                  </div>
                  {pr.note && <div className="text-xs italic mt-0.5">"{pr.note}"</div>}
                  {pr.review_note && <div className="text-xs text-muted-foreground italic mt-0.5">— {pr.review_note}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <div className="font-bold text-foreground">{formatMoney(Number(pr.amount), lang)}</div>
                  {isAdmin && pr.status === "approved" && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(pr)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{lang === "bn" ? "অ্যামাউন্ট এডিট করুন" : "Edit amount"}</TooltipContent>
                    </Tooltip>
                  )}
                </div>
              </div>
              {(pr.status === "pending" || pr.status === "reviewed") && (
                <div className="flex items-center gap-2 flex-wrap pl-14">
                  <Input placeholder={lang === "bn" ? "রিভিউ নোট (ঐচ্ছিক)" : "Review note (optional)"}
                    value={reviewNote[pr.id] ?? ""} onChange={(e)=>setReviewNote(s=>({...s,[pr.id]:e.target.value}))}
                    className="max-w-sm"/>
                  {pr.status === "pending" && isAccountant && !canFinalApprove && (
                    <Button size="sm" onClick={()=>review(pr, "reviewed")} className="bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5"/> {lang === "bn" ? "অনুমোদন (অ্যাডমিনের কাছে পাঠান)" : "Approve → admin"}
                    </Button>
                  )}
                  {canFinalApprove && (
                    <>
                      <Button size="sm" onClick={()=>review(pr, "approved")} className="bg-success text-success-foreground hover:bg-success/90 gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5"/> {t("approve")}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={()=>review(pr, "rejected")} className="gap-1.5">
                        <XCircle className="h-3.5 w-3.5"/> {t("reject")}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <Dialog open={!!editing} onOpenChange={(o)=>!o && setEditing(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{lang === "bn" ? "অ্যামাউন্ট এডিট করুন" : "Edit paid amount"}</DialogTitle>
            <DialogDescription>
              {lang === "bn"
                ? "বিলের পরিশোধিত অংক স্বয়ংক্রিয়ভাবে সমন্বয় হবে।"
                : "The linked bill's paid amount will be adjusted automatically."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">{lang === "bn" ? "অ্যামাউন্ট" : "Amount"}</Label>
            <Input type="number" inputMode="decimal" value={editAmount} onChange={(e)=>setEditAmount(e.target.value)} />
            {editing && (
              <div className="text-xs text-muted-foreground">
                {lang === "bn" ? "আগের অ্যামাউন্ট" : "Previous amount"}: {formatMoney(Number(editing.amount), lang)}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setEditing(null)} disabled={editSaving}>{t("cancel")}</Button>
            <Button onClick={saveEdit} disabled={editSaving}>{t("save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
     </TooltipProvider>
    </AppShell>
  );
}
