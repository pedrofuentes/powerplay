"use client";

import { useState, useEffect, type FormEvent, type ChangeEvent } from "react";

interface ChatMessage {
  role: "user" | "agent";
  content: string;
}

interface ChatPanelProps {
  agentId: string;
  agentName: string;
}

export function ChatPanel({ agentId, agentName }: ChatPanelProps): React.JSX.Element {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasHistory, setHasHistory] = useState(false);

  // Load chat history on mount
  useEffect(() => {
    async function loadHistory(): Promise<void> {
      try {
        const res = await fetch(`/api/agents/${agentId}/chat`);
        if (res.ok) {
          const data = await res.json();
          if (data.messages && data.messages.length > 0) {
            setMessages(data.messages);
            setHasHistory(true);
          }
        }
      } catch {
        // Failed to load history - continue without it
      } finally {
        setLoading(false);
      }
    }
    loadHistory();
  }, [agentId]);

  function handleSubmit(e: FormEvent): void {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage: ChatMessage = { role: "user", content: input };
    const agentMessage: ChatMessage = {
      role: "agent",
      content: `[Live chat with ${agentName} requires an ANTHROPIC_API_KEY to be configured. This is a placeholder response for the MVP dashboard.]`,
    };

    setMessages((prev) => [...prev, userMessage, agentMessage]);
    setInput("");
  }

  return (
    <div className="flex flex-col h-full min-h-[400px] border border-slate-200 rounded-xl overflow-hidden bg-white">
      <div className="py-3 px-4 border-b border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700">
        Chat with {agentName}
        {hasHistory && <span className="font-normal text-slate-500 ml-2">(continued)</span>}
      </div>
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm p-8 text-center">
          Loading conversation...
        </div>
      ) : messages.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-slate-400 text-sm p-8 text-center">
          Send a message to start a conversation with {agentName}.
          <br />
          Note: Live AI responses require an API key to be configured.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3" aria-live="polite">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={
                msg.role === "user"
                  ? "self-end bg-blue-500 text-white py-2 px-3 rounded-[12px_12px_4px_12px] max-w-[75%] text-sm leading-normal"
                  : "self-start bg-slate-100 text-slate-700 py-2 px-3 rounded-[12px_12px_12px_4px] max-w-[75%] text-sm leading-normal"
              }
            >
              {msg.content}
            </div>
          ))}
        </div>
      )}
      <form
        onSubmit={handleSubmit}
        className="flex gap-2 py-3 px-4 border-t border-slate-200 bg-slate-50"
      >
        <input
          type="text"
          value={input}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setInput(e.target.value)}
          placeholder={`Message ${agentName}...`}
          className="flex-1 py-2 px-3 border border-slate-300 rounded-lg text-sm outline-none"
        />
        <button
          type="submit"
          className="py-2 px-4 bg-blue-500 text-white border-none rounded-lg text-sm font-semibold cursor-pointer"
        >
          Send
        </button>
      </form>
    </div>
  );
}
