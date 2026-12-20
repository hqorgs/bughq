import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'AutofixRun',
  table: 'autofix_runs',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'autofix_runs_issue_created', columns: ['issue_id', 'created_at'] },
    { name: 'autofix_runs_project_status', columns: ['project_id', 'status'] },
    { name: 'autofix_runs_one_active_per_issue', columns: ['issue_id'], unique: true, where: `"status" IN ('queued', 'analyzing', 'planning', 'editing', 'creating_pr')` },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    issue_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    created_by: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    status: { required: true, fillable: true, default: 'queued', validation: { rule: schema.string().max(32) } },
    provider: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(32).optional() } },
    model: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    root_cause: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    plan: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    changes: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    branch_name: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    pr_url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    pr_number: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    error: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    started_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    completed_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
