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

const containerStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 400,
  border: "1px solid #e2e8f0",
  borderRadius: 12,
  overflow: "hidden",
  backgroundColor: "#fff",
};

const headerStyle: React.CSSProperties = {
  padding: "0.75rem 1rem",
  borderBottom: "1px solid #e2e8f0",
  backgroundColor: "#f8fafc",
  fontSize: "0.875rem",
  fontWeight: 600,
  color: "#334155",
};

const messagesStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "1rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.75rem",
};

const emptyStyle: React.CSSProperties = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#94a3b8",
  fontSize: "0.875rem",
  padding: "2rem",
  textAlign: "center",
};

const formStyle: React.CSSProperties = {
  display: "flex",
  gap: "0.5rem",
  padding: "0.75rem 1rem",
  borderTop: "1px solid #e2e8f0",
  backgroundColor: "#f8fafc",
};

const inputStyle: React.CSSProperties = {
  flex: 1,
  padding: "0.5rem 0.75rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  fontSize: "0.875rem",
  outline: "none",
  fontFamily: "inherit",
};

const buttonStyle: React.CSSProperties = {
  padding: "0.5rem 1rem",
  backgroundColor: "#3b82f6",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  fontSize: "0.875rem",
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

function userBubbleStyle(): React.CSSProperties {
  return {
    alignSelf: "flex-end",
    backgroundColor: "#3b82f6",
    color: "#fff",
    padding: "0.5rem 0.75rem",
    borderRadius: "12px 12px 4px 12px",
    maxWidth: "75%",
    fontSize: "0.875rem",
    lineHeight: 1.5,
  };
}

function agentBubbleStyle(): React.CSSProperties {
  return {
    alignSelf: "flex-start",
    backgroundColor: "#f1f5f9",
    color: "#334155",
    padding: "0.5rem 0.75rem",
    borderRadius: "12px 12px 12px 4px",
    maxWidth: "75%",
    fontSize: "0.875rem",
    lineHeight: 1.5,
  };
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
    <div style={containerStyle}>
      <div style={headerStyle}>
        Chat with {agentName}
        {hasHistory && <span style={{ fontWeight: 400, color: "#64748b", marginLeft: 8 }}>(continued)</span>}
      </div>
      {loading ? (
        <div style={emptyStyle}>Loading conversation...</div>
      ) : messages.length === 0 ? (
        <div style={emptyStyle}>
          Send a message to start a conversation with {agentName}.
          <br />
          Note: Live AI responses require an API key to be configured.
        </div>
      ) : (
        <div style={messagesStyle}>
          {messages.map((msg, i) => (
            <div
              key={i}
              style={
                msg.role === "user" ? userBubbleStyle() : agentBubbleStyle()
              }
            >
              {msg.content}
            </div>
          ))}
        </div>
      )}
      <form onSubmit={handleSubmit} style={formStyle}>
        <input
          type="text"
          value={input}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setInput(e.target.value)}
          placeholder={`Message ${agentName}...`}
          style={inputStyle}
        />
        <button type="submit" style={buttonStyle}>
          Send
        </button>
      </form>
    </div>
  );
}
