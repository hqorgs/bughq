import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'Release',
  table: 'releases',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'releases_project_version_unique', columns: ['project_id', 'version'], unique: true },
    { name: 'idx_releases_project', columns: ['project_id', 'date_released'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    version: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    ref: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    date_released: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
