DROP INDEX "workflow_wait_states_waiting_by_workflow_idx";--> statement-breakpoint
CREATE INDEX "workflow_wait_states_workflow_status_id_idx" ON "workflow_wait_states" ("workflow_id","status","id");