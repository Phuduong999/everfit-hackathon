"use client";

import { useEffect, useState } from "react";
import {
  Ellipsis,
  Pencil,
  Plus,
  Trash2
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { StoredChatSession } from "@/lib/chat-session-store";
import { cn } from "@/lib/utils";

type ChatSessionSidebarProps = {
  activeSessionId: string | null;
  className?: string;
  onCreateSession: () => void;
  onDeleteSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onSelectSession: (sessionId: string) => void;
  sessions: StoredChatSession[];
};

export function ChatSessionSidebar({
  activeSessionId,
  className,
  onCreateSession,
  onDeleteSession,
  onRenameSession,
  onSelectSession,
  sessions
}: ChatSessionSidebarProps) {
  const [renameSessionId, setRenameSessionId] = useState<string | null>(null);
  const [deleteSessionId, setDeleteSessionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const renameTarget = sessions.find((session) => session.id === renameSessionId) ?? null;
  const deleteTarget = sessions.find((session) => session.id === deleteSessionId) ?? null;

  useEffect(() => {
    if (renameTarget) {
      setRenameValue(renameTarget.title);
    }
  }, [renameTarget]);

  return (
    <>
      <div className={cn("flex h-full flex-col", className)}>
        <Button
          className="h-10 justify-start rounded-2xl bg-[#f2eee5] text-[#2d2d2a] shadow-none hover:bg-[#ece7dc]"
          onClick={onCreateSession}
          variant="ghost"
        >
          <Plus className="size-4" />
          New
        </Button>

        <div className="mt-5 flex items-center justify-between px-1 text-xs uppercase tracking-[0.22em] text-[#6f6b63]">
          <span>Sessions</span>
          <span>{sessions.length}</span>
        </div>

        <div className="mt-3 flex-1 space-y-1 overflow-y-auto pr-1">
          {sessions.map((session) => {
            const active = session.id === activeSessionId;

            return (
              <div
                className={cn(
                  "group relative rounded-xl px-3 py-2.5 transition-colors",
                  active ? "bg-[#f2eee5] text-[#22201c]" : "text-[#5e5a53] hover:bg-[#f7f2e8]"
                )}
                key={session.id}
              >
                <div className="absolute top-2 right-2 z-10 opacity-100 lg:opacity-0 lg:transition-opacity lg:group-hover:opacity-100">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="flex size-7 items-center justify-center rounded-xl text-[#78746d] outline-none transition hover:bg-black/5 hover:text-[#24211d]"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Ellipsis className="size-4" />
                      <span className="sr-only">Open thread actions</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-52 rounded-2xl border-white/10 bg-[#1d1d1f] p-1 text-white shadow-2xl ring-1 ring-white/10"
                      side="right"
                      sideOffset={8}
                    >
                      <DropdownMenuItem
                        className="rounded-xl px-3 py-2.5 text-white focus:bg-white/10 focus:text-white"
                        onClick={() => setRenameSessionId(session.id)}
                      >
                        <Pencil className="size-4" />
                        Rename Thread
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="rounded-xl px-3 py-2.5 text-red-300 focus:bg-red-500/15 focus:text-red-200"
                        onClick={() => setDeleteSessionId(session.id)}
                        variant="destructive"
                      >
                        <Trash2 className="size-4" />
                        Delete Thread
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <button
                  className="w-full pr-10 text-left"
                  onClick={() => onSelectSession(session.id)}
                  type="button"
                >
                  <p className="truncate text-sm font-medium">{session.title}</p>
                </button>
              </div>
            );
          })}

          {sessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#ddd6c8] px-3 py-4 text-sm text-[#8d877d]">
              No threads yet.
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setRenameSessionId(null);
            setRenameValue("");
          }
        }}
        open={renameTarget !== null}
      >
        <DialogContent className="border-white/10 bg-[#1b1b1d] text-white ring-white/10">
          <DialogHeader>
            <DialogTitle>Rename thread</DialogTitle>
            <DialogDescription className="text-white/55">
              Update the title shown in the sidebar for this conversation.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            className="border-white/10 bg-white/5 text-white placeholder:text-white/35"
            onChange={(event) => setRenameValue(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && renameTarget && renameValue.trim()) {
                onRenameSession(renameTarget.id, renameValue.trim());
                setRenameSessionId(null);
                setRenameValue("");
              }
            }}
            placeholder="Thread title"
            value={renameValue}
          />
          <DialogFooter>
            <Button
              onClick={() => {
                setRenameSessionId(null);
                setRenameValue("");
              }}
              variant="outline"
            >
              Cancel
            </Button>
            <Button
              disabled={!renameTarget || !renameValue.trim()}
              onClick={() => {
                if (!renameTarget || !renameValue.trim()) {
                  return;
                }
                onRenameSession(renameTarget.id, renameValue.trim());
                setRenameSessionId(null);
                setRenameValue("");
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setDeleteSessionId(null);
          }
        }}
        open={deleteTarget !== null}
      >
        <AlertDialogContent className="border-white/10 bg-[#1b1b1d] text-white ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete thread?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/55">
              {deleteTarget
                ? `This will permanently remove \"${deleteTarget.title}\" from local history.`
                : "This will permanently remove the selected thread from local history."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/10 bg-transparent text-white hover:bg-white/8 hover:text-white">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!deleteTarget) {
                  return;
                }
                onDeleteSession(deleteTarget.id);
                setDeleteSessionId(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
