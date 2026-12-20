import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ReleaseDeploy',
  table: 'release_deploys',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'idx_release_deploys_project', columns: ['project_id', 'finished_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    release_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    environment: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    name: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(160).optional() } },
    url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    started_at: { required: true, fillable: true, validation: { rule: schema.string() } },
    finished_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
