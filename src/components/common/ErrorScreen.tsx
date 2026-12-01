import { Component, type ReactNode } from "react";
import { useRouteError } from "react-router";
import { AlertTriangle, Home, RotateCw } from "lucide-react";
import i18n from "@/i18n";
import { Button } from "@/components/ui/button";

/** What a crash shows instead of a white page: what happened, reload, or back to the Dashboard. */
function ErrorScreen({ error }: { error: unknown }) {
  const t = (k: string) => i18n.t(k); // plain i18n: this must render even if the React tree around it is broken
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    <div role="alert" className="mx-auto mt-16 max-w-lg rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" /> {t("app.crashTitle")}
      </p>
      <p className="mt-1">{t("app.crashBody")}</p>
      {message && <pre className="mt-3 max-h-40 overflow-auto rounded bg-white/70 p-2 text-xs whitespace-pre-wrap">{message}</pre>}
      <div className="mt-4 flex gap-2">
        <Button size="sm" onClick={() => window.location.reload()}>
          <RotateCw /> {t("app.reload")}
        </Button>
        {/* hash router: a full load of #/ also clears the broken state */}
        <Button size="sm" variant="outline" onClick={() => { window.location.hash = "#/"; window.location.reload(); }}>
          <Home /> {t("app.goHome")}
        </Button>
      </div>
    </div>
  );
}

/** Router `errorElement`: a page that throws while rendering / loading shows this inside the layout (navbar stays). */
export function RouteError() {
  const error = useRouteError();
  console.error(error);
  return <ErrorScreen error={error} />;
}

/** Last line of defence for errors outside the router (providers, toaster). */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    return this.state.error !== undefined ? <ErrorScreen error={this.state.error} /> : this.props.children;
  }
}
