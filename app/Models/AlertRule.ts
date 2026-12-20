import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'AlertRule',
  table: 'alert_rules',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_alert_rules_project', columns: ['project_id', 'enabled'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    name: { required: true, fillable: true, validation: { rule: schema.string().max(160) } },
    enabled: { required: true, fillable: true, default: true, validation: { rule: schema.boolean() } },
    trigger_type: { required: true, fillable: true, validation: { rule: schema.string().max(48) } },
    threshold_count: { type: 'float', required: true, fillable: true, default: 1, validation: { rule: schema.number() } },
    window_minutes: { required: true, fillable: true, default: 5, validation: { rule: schema.number().integer() } },
    environment: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    level: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(32).optional() } },
    tag_filter: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(160).optional() } },
    cooldown_minutes: { required: true, fillable: true, default: 30, validation: { rule: schema.number().integer() } },
    last_triggered_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    actions_json: { type: 'json', required: true, fillable: true, default: '[]', validation: { rule: schema.string() } },
  },
})
