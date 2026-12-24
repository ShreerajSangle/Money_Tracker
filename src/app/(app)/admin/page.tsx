import { History, UserPlus, Users } from "lucide-react";
import { InviteForm, MemberActions } from "@/components/admin-forms";
import { Badge, Card } from "@/components/card";
import { PageHead } from "@/components/page-head";
import { requireOwner } from "@/lib/access";
import type { Member } from "@/lib/session-rules";

export const metadata = { title: "Admin" };

const activity: Record<string, string> = {
  signed_in: "signed in", joined: "joined", downloaded: "downloaded their data", signed_out_everywhere: "signed out everywhere",
  invited: "was invited", removed: "was removed", access_reset: "had their access reset",
};
const when = new Intl.DateTimeFormat("en-IE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Dublin" });

export default async function Page() {
  const { db, member: me } = await requireOwner();
  const [members, log] = await Promise.all([
    db.from("members").select("user_id, display_name, role, status, access_reset_at").order("created_at"),
    db.from("activity_log").select("id, user_id, kind, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  if (members.error || log.error) throw new Error("Could not load access details");
  const people = members.data as Member[];
  const names = new Map(people.map((p) => [p.user_id, p.display_name]));
  return (
    <>
      <PageHead title="Who has access." remark="Never what they spend." />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card title="People" icon={Users} badge={<Badge>{people.filter((p) => p.status === "active").length} active</Badge>} className="lg:col-span-2">
          <ul className="divide-y divide-line">
            {people.map((p) => (
              <li key={p.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div><p className="font-semibold">{p.display_name}</p><p className="small text-soft">{p.role === "owner" ? "Owner" : p.status[0].toUpperCase() + p.status.slice(1)}</p></div>
                {p.user_id !== me.user_id && <MemberActions userId={p.user_id} name={p.display_name} removed={p.status === "removed"} />}
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Invite someone" icon={UserPlus} tone="umber"><InviteForm /></Card>
        <Card title="Recent activity" icon={History} className="lg:col-span-3">
          <ul className="grid gap-2">
            {log.data.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-x-4">
                <span>{names.get(entry.user_id) ?? "Someone"} {activity[entry.kind] ?? entry.kind}</span>
                <time className="small text-soft" dateTime={entry.created_at}>{when.format(new Date(entry.created_at))}</time>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
