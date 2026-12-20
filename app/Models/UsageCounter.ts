import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UsageCounter',
  table: 'usage_counters',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'usage_counters_owner_period_unique', columns: ['owner_id', 'period'], unique: true },
  ],
  attributes: {
    owner_id: { required: true, fillable: true, validation: { rule: schema.number().integer() } },
    period: { required: true, fillable: true, validation: { rule: schema.string().max(7) } },
    accepted: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    rejected: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    notified_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    updated_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
