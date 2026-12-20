import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UptimeCheck',
  table: 'uptime_checks',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'idx_uptime_checks_monitor', columns: ['monitor_id', 'checked_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    monitor_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    ok: { required: true, fillable: true, validation: { rule: schema.boolean() } },
    status_code: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    latency_ms: { type: 'float', required: true, fillable: true, default: 0, validation: { rule: schema.number() } },
    error: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    checked_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
