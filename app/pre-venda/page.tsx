import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SalesMeeting } from "@/components/SalesMeeting";
import { getSessionUser, isCliente } from "@/lib/session";

export default async function PreVendaPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");
  return <AppShell role={user.role}><SalesMeeting owner={user.id} /></AppShell>;
}
