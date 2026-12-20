import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PerfProfile',
  table: 'perf_profiles',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_perf_profiles_project', columns: ['project_id', 'created_at'] },
    { name: 'idx_perf_profiles_trace', columns: ['project_id', 'trace_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    transaction_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    trace_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    platform: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(32).optional() } },
    duration_ms: { type: 'float', required: true, fillable: true, default: 0, validation: { rule: schema.number() } },
    sample_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    flamegraph_json: { type: 'json', required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
