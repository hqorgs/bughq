import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'AlertDelivery',
  table: 'alert_deliveries',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_alert_deliveries_project', columns: ['project_id', 'created_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    rule_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    issue_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    channel: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    status: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    detail: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
