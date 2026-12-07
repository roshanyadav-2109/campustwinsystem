import { TaskList } from "../task-list";

export const metadata = { title: "Tasks" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <TaskList view="overdue" />;
}
