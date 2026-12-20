import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'IssueRead',
  table: 'issue_reads',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'issue_reads_user_issue_unique', columns: ['user_id', 'issue_id'], unique: true },
    { name: 'issue_reads_user_project', columns: ['user_id', 'project_id'] },
  ],
  attributes: {
    user_id: { required: true, fillable: true, validation: { rule: schema.number().integer() } },
    issue_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    seen_at: { required: true, fillable: true, validation: { rule: schema.string() } },
    seen_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
  },
})
