import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ProjectOwnershipRule',
  table: 'project_ownership_rules',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_ownership_rules_project', columns: ['project_id', 'priority'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    matcher_type: { required: true, fillable: true, default: 'path', validation: { rule: schema.string().max(32) } },
    pattern: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    owner_email: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    priority: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
  },
})
