import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'HqUsageCounter',
  table: 'hq_usage_counters',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'hq_usage_counters_owner_meter_period_unique', columns: ['owner', 'meter', 'period'], unique: true },
  ],
  attributes: {
    owner: { required: true, fillable: true, validation: { rule: schema.string().max(191) } },
    meter: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    period: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    used: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
  },
})
