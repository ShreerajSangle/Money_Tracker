import { Download } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/card";
import { DeleteForm } from "@/components/forms";
import { PageHead } from "@/components/page-head";
import { requireMember } from "@/lib/access";
import { hasFreshCode } from "@/lib/session-rules";
import { othersHaveAccess } from "@/lib/supabase/admin";

export const metadata = { title: "Delete your account" };

export default async function Page() {
  const { claims, member } = await requireMember("/account/delete");
  if (!hasFreshCode(claims)) redirect("/verify?next=%2Faccount%2Fdelete");
  const stuck = member.role === "owner" && (await othersHaveAccess());
  return (
    <>
      <PageHead title="Delete your account." remark="This can’t be undone." />
      <div className="screen">
        <Card title="What goes">
          <p className="mb-4 max-w-[60ch]">Every payment, budget, bill, goal, debt and savings account you recorded, every receipt you added, and your sign-in.</p>
          {stuck ? <p className="max-w-[60ch] font-medium">Other people still use this site, and only you can let them in. <Link href="/admin" className="link">Remove their access in Admin</Link> first.</p> : <DeleteForm />}
        </Card>
        <Card title="Keep a copy first">
          <p className="mb-4 text-soft">A spreadsheet of everything you recorded. Receipts aren’t in it.</p>
          <a href="/reports/download" className="button button-quiet self-start"><Download aria-hidden size={18} />Download your records</a>
        </Card>
      </div>
    </>
  );
}
