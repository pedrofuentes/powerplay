/**
 * Communication policy for controlling agent-to-agent messaging.
 *
 * When no policy is set, all communication is allowed (backward compatible).
 * When set, the policy restricts which agents can message each other.
 *
 * @module security/communication-policy
 * @public
 */

/** Controls which agents can communicate with each other. */
export interface CommunicationPolicy {
  /** If set, only these agent-to-agent pairs are allowed. Format: "sender-id:recipient-id" */
  allowedPairs?: string[];
  /** If true, all messages must go to/from the manager agent (unless overridden by allowedPairs) */
  requireManagerRelay?: boolean;
}
