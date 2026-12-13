import { redirect } from "next/navigation";
import { currentOrderUser } from "@/db/admin-auth";
import { WorkerDesk } from "./worker-desk";

export const dynamic = "force-dynamic";

export default async function WorkerOrders() {
  const user = await currentOrderUser();
  if (!user) redirect("/admin/login");
  if (!user.worker) redirect("/admin/orders");
  return <><div className="admin-session-bar"><span>Worker: <b>{user.username}</b></span>
    <form action="/api/admin/logout" method="post"><button>Logout</button></form></div><WorkerDesk /></>;
}
