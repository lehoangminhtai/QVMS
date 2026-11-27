import { createHashRouter, Navigate, RouterProvider } from "react-router";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppDataProvider } from "./providers/AppDataProvider";
import { TaskUIProvider } from "@/features/validation-tasks/TaskUIProvider";
import { AppLayout } from "./layout/AppLayout";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { TasksPage } from "@/features/validation-tasks/TasksPage";
import { GanttPage } from "@/features/gantt/GanttPage";
import { MasterDataPage } from "@/features/master-data/MasterDataPage";

// Hash routing: /web_develop/qvms/#/tasks — works on any static host without server rewrites.
const router = createHashRouter([
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "tasks", element: <TasksPage /> },
      { path: "gantt", element: <GanttPage /> },
      { path: "master-data/:kind?", element: <MasterDataPage /> },
      { path: "settings", element: <Navigate to="/master-data" replace /> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300}>
        <AppDataProvider>
          <TaskUIProvider>
            <RouterProvider router={router} />
          </TaskUIProvider>
        </AppDataProvider>
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ className: "text-sm" }} />
      </TooltipProvider>
    </MotionConfig>
  );
}
