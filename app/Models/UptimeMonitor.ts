import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UptimeMonitor',
  table: 'uptime_monitors',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_uptime_monitors_project', columns: ['project_id', 'enabled'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    name: { required: true, fillable: true, validation: { rule: schema.string().max(160) } },
    url: { required: true, fillable: true, validation: { rule: schema.string() } },
    method: { required: true, fillable: true, default: 'GET', validation: { rule: schema.string().max(16) } },
    expected_status: { required: true, fillable: true, default: 200, validation: { rule: schema.number().integer() } },
    expected_body: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    interval_sec: { required: true, fillable: true, default: 60, validation: { rule: schema.number().integer() } },
    timeout_ms: { required: true, fillable: true, default: 10000, validation: { rule: schema.number().integer() } },
    status: { required: true, fillable: true, default: 'unknown', validation: { rule: schema.string().max(32) } },
    last_status_code: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    last_latency_ms: { type: 'float', required: false, nullable: true, fillable: true, validation: { rule: schema.number().optional() } },
    last_checked_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    enabled: { required: true, fillable: true, default: true, validation: { rule: schema.boolean() } },
  },
})
