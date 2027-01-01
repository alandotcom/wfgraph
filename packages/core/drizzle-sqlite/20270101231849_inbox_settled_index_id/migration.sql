DROP INDEX `inbox_settled_idx`;--> statement-breakpoint
CREATE INDEX `inbox_settled_idx` ON `workflow_event_inbox` (`received_at`,`id`) WHERE "workflow_event_inbox"."status" <> 'pending';