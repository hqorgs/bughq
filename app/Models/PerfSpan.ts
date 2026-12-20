import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PerfSpan',
  table: 'perf_spans',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'idx_perf_spans_tx', columns: ['transaction_id'] },
    { name: 'idx_perf_spans_trace', columns: ['project_id', 'trace_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    transaction_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    trace_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    span_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    parent_span_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    op: { required: true, fillable: true, default: 'function', validation: { rule: schema.string().max(64) } },
    description: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    status: { required: true, fillable: true, default: 'ok', validation: { rule: schema.string().max(32) } },
    start_offset_ms: { type: 'float', required: true, fillable: true, default: 0, validation: { rule: schema.number() } },
    duration_ms: { type: 'float', required: true, fillable: true, default: 0, validation: { rule: schema.number() } },
    data_json: { type: 'json', required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
