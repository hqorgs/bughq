import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ReplaySegment',
  table: 'replay_segments',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_replay_segments_replay', columns: ['replay_id', 'segment_index'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    replay_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    segment_index: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    storage_key: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    payload_json: { type: 'json', required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    byte_size: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
  },
})
