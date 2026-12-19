import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext, useRevalidator } from "react-router";
import type { Route } from "./+types/_app.chat.$chatId";
import { Thread } from "~/components/Thread";
import { Composer } from "~/components/Composer";
import { ChoiceDialog, TextPromptDialog } from "~/components/Dialogs";
import { useToast } from "~/components/Toasts";
import { api } from "~/lib/api";
import { isMissingChat, loadChatDto } from "~/lib/chat-data.server";
import { requireActor } from "~/lib/server-data.server";
import type { ShellData } from "~/lib/types";
import { useGenerationStream } from "~/lib/useGenerationStream";
import { useTemporaryChat } from "~/components/TemporaryChat";
import type { AttachmentDto, ChatDto } from "~/lib/dto";

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await requireActor(request);
  const chatId = params.chatId ?? "";
  try {
    return { chat: await loadChatDto(user.id, chatId) };
  } catch (error) {
    if (isMissingChat(error)) return { chat: null };
    throw error;
  }
}

export default function ChatPage({ loaderData }: Route.ComponentProps) {
  const shell = useOutletContext<ShellData>();
  const revalidator = useRevalidator();
  const toast = useToast();
  const [chat, setChat] = useState<ChatDto | null>(loaderData.chat);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [seed, setSeed] = useState<{ text: string; nonce: number }>({ text: "", nonce: 0 });
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const resumedRef = useRef(false);
  const { setTemporary } = useTemporaryChat();

  useEffect(() => {
    setChat(loaderData.chat);
  }, [loaderData.chat]);

  useEffect(() => {
    setTemporary(chat?.temporary === true);
    return () => setTemporary(false);
  }, [chat?.id, chat?.temporary, setTemporary]);

  useEffect(() => {
    const isTemporary = chat?.temporary === true;
    const id = chat?.id;
    if (!isTemporary || id === undefined) return;
    return () => {
      setTimeout(() => {
        if (window.location.pathname.includes(id)) return;
        void api(`/api/chats/${id}`, { method: "DELETE" }).catch(() => undefined);
      }, 80);
    };
  }, [chat?.id, chat?.temporary]);

  const models = shell.models;
  const chatId = chat?.id ?? "";
  const [model, setModel] = useState<string | null>(null);
  const [think, setThink] = useState(false);

  const effectiveModel =
    model ?? chat?.modelResource ?? shell.session.defaultModel ?? models[0]?.resource ?? null;

  const modelEntry = models.find((entry) => entry.resource === effectiveModel) ?? null;

  const stream = useGenerationStream(chatId, {
    onSettled: () => {
      setPendingText(null);
      revalidator.revalidate();
    },
  });

  const streaming = stream.state.status === "running";

  useEffect(() => {
    if (chat?.activeGenerationId && !resumedRef.current) {
      resumedRef.current = true;
      stream.attach(chat.activeGenerationId);
    }
  }, [chat?.activeGenerationId, stream]);

  useEffect(() => {
    if (stream.state.status === "error") setPendingText(null);
  }, [stream.state.status]);

  const lastAssistant = useMemo(() => {
    if (!chat) return null;
    for (let index = chat.messages.length - 1; index >= 0; index -= 1) {
      const message = chat.messages[index];
      if (message?.role === "assistant") return message;
    }
    return null;
  }, [chat]);

  const send = useCallback(
    async (input: { text: string; attachments: AttachmentDto[] }) => {
      if (!chat) return;
      setPendingText(input.text);
      await stream.send({ content: input.text, model: effectiveModel, think });
    },
    [chat, stream, effectiveModel, think],
  );

  const regenerate = useCallback(
    async (messageId: string) => {
      await stream.regenerate(messageId, effectiveModel, think);
    },
    [stream, effectiveModel, think],
  );

  const retry = useCallback(async () => {
    if (lastAssistant) {
      await stream.regenerate(lastAssistant.id, effectiveModel, think);
      return;
    }
    if (pendingText) {
      await stream.send({ content: pendingText, model: effectiveModel, think });
    }
  }, [lastAssistant, pendingText, stream, effectiveModel, think]);

  const deleteFrom = useCallback(
    async (messageId: string) => {
      if (!chat) return;
      try {
        await api(`/api/chats/${chat.id}/messages/${messageId}`, { method: "DELETE" });
        revalidator.revalidate();
      } catch {
        toast("That message could not be deleted", "error");
      }
    },
    [chat, revalidator, toast],
  );

  const stop = useCallback(async () => {
    await stream.stop();
  }, [stream]);

  const selectModel = useCallback(
    async (resource: string) => {
      setModel(resource);
      if (!chat) return;
      try {
        await api(`/api/chats/${chat.id}`, { method: "PATCH", body: { model: resource } });
      } catch {
        toast("The model could not be saved for this conversation", "error");
      }
    },
    [chat, toast],
  );

  const renameChat = async (title: string) => {
    if (!chat) return;
    try {
      await api(`/api/chats/${chat.id}`, { method: "PATCH", body: { title } });
      revalidator.revalidate();
    } catch {
      toast("The title could not be saved", "error");
    }
  };

  const moveChat = async (projectId: string) => {
    if (!chat) return;
    try {
      await api(`/api/chats/${chat.id}`, {
        method: "PATCH",
        body: { projectId: projectId === "none" ? null : projectId },
      });
      revalidator.revalidate();
    } catch {
      toast("The conversation could not be moved", "error");
    }
  };

  const newChat = async () => {
    try {
      const created = await api<{ chat: { id: string } }>("/api/chats", {
        method: "POST",
        body: {},
      });
      window.location.href = `/chat/${created.chat.id}`;
    } catch {
      toast("A new chat could not be started", "error");
    }
  };

  if (!chat) {
    return (
      <div className="page">
        <div className="empty-thread">
          <h1>This conversation is not here</h1>
          <p>
            It may have been deleted, or it belongs to another account. Start a new chat from the
            sidebar.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Thread
        messages={chat.messages}
        artifacts={chat.artifacts}
        stream={stream.state}
        pendingUserText={pendingText}
        onRegenerate={(messageId) => void regenerate(messageId)}
        onEditAndResend={(_messageId, text) => setSeed({ text, nonce: seed.nonce + 1 })}
        onDeleteFrom={(messageId) => void deleteFrom(messageId)}
        onRetry={() => void retry()}
        reducedMotion={false}
      />
      <Composer
        chatId={chat.id}
        models={models}
        model={effectiveModel}
        onModelChange={(resource) => void selectModel(resource)}
        think={think}
        onThinkChange={setThink}
        onSend={(input) => void send(input)}
        onStop={() => void stop()}
        streaming={streaming}
        providerDown={models.length === 0}
        supportsThinking={modelEntry?.capabilities.reasoning ?? false}
        supportsImages={modelEntry?.capabilities.image ?? false}
        initialText={seed.text}
        seedNonce={seed.nonce}
        onRename={() => setRenaming(true)}
        onMoveToProject={() => setMoving(true)}
        onNewChat={() => void newChat()}
        onReadLastAloud={() => {
          if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
          if (!lastAssistant) return;
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(lastAssistant.text));
        }}
      />

      <TextPromptDialog
        open={renaming}
        title="Rename conversation"
        label="Title"
        initialValue={chat.title}
        confirmLabel="Save"
        onConfirm={(value) => void renameChat(value)}
        onOpenChange={setRenaming}
      />
      <ChoiceDialog
        open={moving}
        title="Move to project"
        options={[
          { value: "none", label: "No project" },
          ...shell.projects.map((project) => ({ value: project.id, label: project.name })),
        ]}
        confirmLabel="Move"
        onConfirm={(value) => void moveChat(value)}
        onOpenChange={setMoving}
      />
    </>
  );
}
