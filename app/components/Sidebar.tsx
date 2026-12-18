import { Link } from "react-router";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Download,
  FolderPlus,
  Library,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Shield,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react";
import type { ChatSummaryDto, ProjectDto, SessionDto } from "~/lib/dto";

export type ChatMenuAction =
  | { type: "pin"; pinned: boolean }
  | { type: "rename" }
  | { type: "move" }
  | { type: "export" }
  | { type: "delete" };

interface SidebarProps {
  session: SessionDto;
  chats: ChatSummaryDto[];
  projects: ProjectDto[];
  activeChatId: string | null;
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onNewProject: () => void;
  onSearch: () => void;
  onChatAction: (chatId: string, action: ChatMenuAction) => void;
}

function initials(name: string): string {
  return name
    .split(/[.\-_ ]+/)
    .filter((part) => part.length > 0)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function Sidebar({
  session,
  chats,
  projects,
  activeChatId,
  open,
  onClose,
  onNewChat,
  onNewProject,
  onSearch,
  onChatAction,
}: SidebarProps) {
  const pinned = chats.filter((chat) => chat.pinned);
  const recents = chats.filter((chat) => !chat.pinned);
  const user = session.user;

  const renderChat = (chat: ChatSummaryDto) => (
    <div
      key={chat.id}
      className="recents__item"
      data-active={chat.id === activeChatId ? "true" : "false"}
    >
      {chat.pinned ? <Pin size={12} className="recents__pin" aria-hidden="true" /> : null}
      <Link to={`/chat/${chat.id}`} className="recents__link" title={chat.title} onClick={onClose}>
        {chat.malformed ? "Unreadable conversation" : chat.title}
      </Link>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="icon-button recents__menu-button"
            aria-label={`Actions for ${chat.title}`}
          >
            <MoreHorizontal size={14} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="popover" sideOffset={4} align="end">
            <DropdownMenu.Item
              className="menu-item"
              onSelect={() => onChatAction(chat.id, { type: "pin", pinned: !chat.pinned })}
            >
              {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              {chat.pinned ? "Unpin" : "Pin"}
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="menu-item"
              onSelect={() => onChatAction(chat.id, { type: "rename" })}
            >
              <Pencil size={14} /> Rename
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="menu-item"
              onSelect={() => onChatAction(chat.id, { type: "move" })}
            >
              <SquareArrowOutUpRight size={14} /> Move to project
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="menu-item"
              onSelect={() => onChatAction(chat.id, { type: "export" })}
            >
              <Download size={14} /> Export as Markdown
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-separator" />
            <DropdownMenu.Item
              className="menu-item"
              data-tone="danger"
              onSelect={() => onChatAction(chat.id, { type: "delete" })}
            >
              <Trash2 size={14} /> Delete
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );

  return (
    <aside className="sidebar" data-open={open ? "true" : "false"} aria-label="Conversations">
      <div className="sidebar__tools">
        <button type="button" className="icon-button" aria-label="Search" onClick={onSearch}>
          <Search size={16} />
        </button>
        <button
          type="button"
          className="icon-button sidebar-toggle"
          aria-label="Close menu"
          onClick={onClose}
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      <button type="button" className="nav-row" onClick={onNewChat}>
        <Plus size={16} /> New chat
      </button>
      <Link to="/library" className="nav-row" onClick={onClose}>
        <Library size={16} /> Library
      </Link>

      <div className="sidebar__section">
        <div className="sidebar__section-head">
          <h2>Projects</h2>
        </div>
        <button type="button" className="nav-row nav-row--muted" onClick={onNewProject}>
          <FolderPlus size={16} /> New project
        </button>
        {projects.length === 0 ? (
          <p className="empty-hint">Group related chats into a project.</p>
        ) : (
          projects.map((project) => (
            <Link
              key={project.id}
              to={`/projects/${project.id}`}
              className="nav-row"
              onClick={onClose}
            >
              <Library size={16} /> {project.name}
            </Link>
          ))
        )}
      </div>

      <div className="sidebar__section" style={{ minHeight: 0 }}>
        <div className="sidebar__section-head">
          <h2>Recents</h2>
        </div>
        <div className="recents">
          {chats.length === 0 ? (
            <p className="empty-hint">Your chats will appear here.</p>
          ) : (
            [...pinned, ...recents].map(renderChat)
          )}
        </div>
      </div>

      <div className="account">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="account__button"
              aria-label={`${user?.username ?? "Signed out"} ${
                user?.role === "admin" ? "Administrator" : "Member"
              }, account menu`}
            >
              <span className="avatar" aria-hidden="true">
                {initials(user?.username ?? "?")}
              </span>
              <span className="account__text">
                <span className="account__name">{user?.username ?? "Signed out"}</span>
                <span className="account__meta">
                  {user?.role === "admin" ? "Administrator" : "Member"}
                </span>
              </span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="popover" side="top" align="start" sideOffset={6}>
              <DropdownMenu.Item className="menu-item" asChild>
                <Link to="/settings">
                  <Settings size={14} /> Settings
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" asChild>
                <Link to="/settings#appearance">
                  <PanelLeftClose size={14} /> Appearance
                </Link>
              </DropdownMenu.Item>
              {user?.role === "admin" ? (
                <DropdownMenu.Item className="menu-item" asChild>
                  <Link to="/admin">
                    <Shield size={14} /> Admin
                  </Link>
                </DropdownMenu.Item>
              ) : null}
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Item className="menu-item" asChild>
                <Link to="/signout">
                  <LogOut size={14} /> Sign out
                </Link>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </aside>
  );
}
