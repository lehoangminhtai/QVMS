import { createHashRouter, Navigate, Outlet, RouterProvider, useLocation } from "react-router";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "./providers/AuthProvider";
import { AppDataProvider } from "./providers/AppDataProvider";
import { TaskUIProvider } from "@/features/validation-tasks/TaskUIProvider";
import { AppLayout } from "./layout/AppLayout";
import { LoginPage } from "@/features/auth/LoginPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { TasksPage } from "@/features/validation-tasks/TasksPage";
import { GanttPage } from "@/features/gantt/GanttPage";
import { MasterDataPage } from "@/features/master-data/MasterDataPage";

/** Everything except /login needs a session; data is loaded only after sign-in (and reloaded per user). */
function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return (
    <AppDataProvider key={session.user.id}>
      <TaskUIProvider>
        <AppLayout>
          <Outlet />
        </AppLayout>
      </TaskUIProvider>
    </AppDataProvider>
  );
}

// Hash routing: /web_develop/qvms/#/tasks — works on any static host without server rewrites.
const router = createHashRouter([
  { path: "/login", element: <LoginPage /> },
  {
    element: <RequireAuth />,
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
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ className: "text-sm" }} />
      </TooltipProvider>
    </MotionConfig>
  );
}
