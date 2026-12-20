import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'IssueActivity',
  table: 'issue_activities',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_issue_activities_issue', columns: ['issue_id', 'created_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    issue_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    actor_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    actor_email: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    type: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    data: { type: 'json', required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
