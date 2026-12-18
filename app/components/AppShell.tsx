import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useRevalidator } from "react-router";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Download, Ghost, MoreHorizontal, PanelLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { Sidebar, type ChatMenuAction } from "~/components/Sidebar";
import { CommandPalette } from "~/components/CommandPalette";
import { ChoiceDialog, ConfirmDialog, TextPromptDialog } from "~/components/Dialogs";
import { api } from "~/lib/api";
import { useTemporaryChat } from "~/components/TemporaryChat";
import type { ChatSummaryDto, ProjectDto, SessionDto } from "~/lib/dto";

interface AppShellProps {
  session: SessionDto;
  chats: ChatSummaryDto[];
  projects: ProjectDto[];
  children: ReactNode;
  currentChatId: string | null;
}

export function AppShell({ session, chats, projects, children, currentChatId }: AppShellProps) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { temporary } = useTemporaryChat();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState("");
  const [movingId, setMovingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === currentChatId) ?? null,
    [chats, currentChatId],
  );

  useEffect(() => {
    document.documentElement.dataset.hydrated = "true";
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const refresh = () => revalidator.revalidate();

  const newChat = async (temporaryChat = false) => {
    try {
      const created = await api<{ chat: { id: string } }>("/api/chats", {
        method: "POST",
        body: temporaryChat ? { temporary: true } : {},
      });
      refresh();
      navigate(`/chat/${created.chat.id}`);
      setDrawerOpen(false);
    } catch {
      return;
    }
  };

  const createProject = async (name: string) => {
    try {
      await api("/api/projects", { method: "POST", body: { name } });
      refresh();
    } catch {
      return;
    }
  };

  const chatAction = async (chatId: string, action: ChatMenuAction) => {
    const chat = chats.find((entry) => entry.id === chatId);
    switch (action.type) {
      case "pin":
        await api(`/api/chats/${chatId}`, {
          method: "PATCH",
          body: { pinned: action.pinned },
        });
        refresh();
        return;
      case "rename":
        setRenamingId(chatId);
        setRenamingTitle(chat?.title ?? "");
        return;
      case "move":
        setMovingId(chatId);
        return;
      case "delete":
        setDeletingId(chatId);
        return;
      case "export":
        window.location.href = `/api/chats/${chatId}/export`;
        return;
      default:
        return;
    }
  };

  const confirmRename = async (title: string) => {
    if (!renamingId) return;
    await api(`/api/chats/${renamingId}`, { method: "PATCH", body: { title } });
    setRenamingId(null);
    refresh();
  };

  const confirmMove = async (projectId: string) => {
    if (!movingId) return;
    await api(`/api/chats/${movingId}`, {
      method: "PATCH",
      body: { projectId: projectId === "none" ? null : projectId },
    });
    setMovingId(null);
    refresh();
  };

  const confirmDelete = async () => {
    if (!deletingId) return;
    await api(`/api/chats/${deletingId}`, { method: "DELETE" });
    const wasActive = deletingId === currentChatId;
    setDeletingId(null);
    refresh();
    if (wasActive) navigate("/");
  };

  const deletingChat = chats.find((chat) => chat.id === deletingId) ?? null;

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to conversation
      </a>
      <div className="shell">
        <header className="topbar">
          <button
            type="button"
            className="icon-button sidebar-toggle"
            aria-label="Open menu"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <PanelLeft size={16} />
          </button>
          <a className="brand" href="/">
            <span className="brand__mark" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M2 6h8M6 2v8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            ChatUI
          </a>

          <div className="topbar__title">
            {temporary ? (
              <span className="badge" title="This conversation is deleted when you leave it">
                Temporary
              </span>
            ) : null}
            {activeChat ? <span className="topbar__title-text">{activeChat.title}</span> : null}
            {activeChat ? (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button type="button" className="icon-button" aria-label="Conversation actions">
                    <MoreHorizontal size={16} />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content className="popover" align="end" sideOffset={6}>
                    <DropdownMenu.Item
                      className="menu-item"
                      onSelect={() => {
                        setRenamingId(activeChat.id);
                        setRenamingTitle(activeChat.title);
                      }}
                    >
                      <Pencil size={14} /> Rename
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className="menu-item"
                      onSelect={() => {
                        window.location.href = `/api/chats/${activeChat.id}/export`;
                      }}
                    >
                      <Download size={14} /> Export as Markdown
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className="menu-item" onSelect={() => void newChat()}>
                      <Plus size={14} /> New chat
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className="menu-item" onSelect={() => void newChat(true)}>
                      <Ghost size={14} /> New temporary chat
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className="menu-separator" />
                    <DropdownMenu.Item
                      className="menu-item"
                      data-tone="danger"
                      onSelect={() => setDeletingId(activeChat.id)}
                    >
                      <Trash2 size={14} /> Delete
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            ) : null}
          </div>
        </header>

        {session.notice ? (
          <div className="notice-banner" data-tone={session.notice.tone} role="status">
            {session.notice.text}
          </div>
        ) : null}

        <div className="layout">
          {drawerOpen ? (
            <button
              type="button"
              className="drawer-backdrop"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
            />
          ) : null}
          <Sidebar
            session={session}
            chats={chats}
            projects={projects}
            activeChatId={currentChatId}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onNewChat={() => void newChat()}
            onNewProject={() => setProjectDialogOpen(true)}
            onSearch={() => setPaletteOpen(true)}
            onChatAction={(chatId, action) => void chatAction(chatId, action)}
          />
          <main className="main" id="main-content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      <TextPromptDialog
        open={renamingId !== null}
        title="Rename conversation"
        label="Title"
        initialValue={renamingTitle}
        confirmLabel="Save"
        onConfirm={(value) => void confirmRename(value)}
        onOpenChange={(open) => {
          if (!open) setRenamingId(null);
        }}
      />

      <TextPromptDialog
        open={projectDialogOpen}
        title="New project"
        description="Projects group related conversations."
        label="Project name"
        initialValue=""
        confirmLabel="Create project"
        onConfirm={(value) => void createProject(value)}
        onOpenChange={setProjectDialogOpen}
      />

      <ChoiceDialog
        open={movingId !== null}
        title="Move to project"
        options={[
          { value: "none", label: "No project" },
          ...projects.map((project) => ({ value: project.id, label: project.name })),
        ]}
        confirmLabel="Move"
        onConfirm={(value) => void confirmMove(value)}
        onOpenChange={(open) => {
          if (!open) setMovingId(null);
        }}
      />

      <ConfirmDialog
        open={deletingId !== null}
        title={`Delete "${deletingChat?.title ?? "this conversation"}"?`}
        description="The Markdown file is removed from this server. This cannot be undone."
        confirmLabel="Delete conversation"
        onConfirm={() => void confirmDelete()}
        onOpenChange={(open) => {
          if (!open) setDeletingId(null);
        }}
      />
    </>
  );
}
