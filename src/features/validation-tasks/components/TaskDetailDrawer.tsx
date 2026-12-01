import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GripVertical, X } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ResizeHandle } from "@/components/common/ResizeHandle";
import { storageService } from "@/services/data/storageService";
import { TaskView } from "./TaskFormDialog";

interface Props {
  task?: ValidationTask;
  open: boolean;
  onClose(): void;
  onEdit(): void;
  onDelete(): void;
}

const WIDTH_KEY = "taskDrawer.width";
const DEF_W = 640;
const MIN_W = 420; // narrower and the label / value rows start to wrap
const maxW = () => window.innerWidth - 48;

/**
 * Side panel with the same read-only view as the task popup (Tasks page). Its left edge drags to resize (width
 * remembered); the body's columns follow the width (container queries in TaskView), so a wide panel scrolls less.
 */
export function TaskDetailDrawer({ task, open, onClose, onEdit, onDelete }: Props) {
  const { t } = useTranslation();
  const [width, setWidthState] = useState(() => storageService.get<number>(WIDTH_KEY) ?? DEF_W);
  const setWidth = (w: number) => {
    setWidthState(w);
    if (w === DEF_W) storageService.remove(WIDTH_KEY);
    else storageService.set(WIDTH_KEY, w);
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full max-w-full gap-0 overflow-visible p-0 sm:max-w-none"
        style={{ width: Math.min(width, maxW()) }}
      >
        <ResizeHandle
          reverse
          width={width}
          min={MIN_W}
          max={maxW()}
          def={DEF_W}
          onChange={setWidth}
          label={t("tasks:drawer.resize")}
          className="group/edge right-auto -left-1.5 hidden w-3 items-center justify-center sm:flex"
        >
          <span className="pointer-events-none flex h-7 w-3 items-center justify-center rounded-sm border bg-card text-muted-foreground shadow-sm group-hover/edge:border-primary group-hover/edge:text-primary">
            <GripVertical className="size-3" />
          </span>
        </ResizeHandle>
        <SheetClose
          className="absolute top-3 right-3 z-10 flex size-7 items-center justify-center rounded-md border border-red-700 bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-300 focus-visible:outline-none"
          aria-label={t("actions.close")}
        >
          <X className="size-4" />
        </SheetClose>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {task ? (
            <TaskView task={task} onEdit={onEdit} onDelete={onDelete} />
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              <SheetTitle className="sr-only">{t("tasks:drawer.description")}</SheetTitle>
              {t("empty.taskNotFound")}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
