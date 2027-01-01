DROP INDEX "workflow_event_inbox_settled_idx";--> statement-breakpoint
CREATE INDEX "workflow_event_inbox_settled_idx" ON "workflow_event_inbox" ("received_at","id") WHERE "status" <> 'pending';