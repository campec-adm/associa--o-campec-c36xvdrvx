migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('solicitacoes_exclusao')

    // 1. Assinatura desenhada do solicitante (arquivo de imagem PNG/JPEG/WEBP)
    if (!col.fields.getByName('assinatura')) {
      col.fields.add(
        new FileField({
          name: 'assinatura',
          required: false,
          maxSelect: 1,
          maxSize: 5242880, // 5MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        }),
      )
    }

    // 2. Cópia do documento de identificação (foto ou PDF)
    if (!col.fields.getByName('documento')) {
      col.fields.add(
        new FileField({
          name: 'documento',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10MB
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('solicitacoes_exclusao')
      const assinaturaField = col.fields.getByName('assinatura')
      if (assinaturaField) {
        col.fields.removeByName('assinatura')
      }
      const docField = col.fields.getByName('documento')
      if (docField) {
        col.fields.removeByName('documento')
      }
      app.save(col)
    } catch (_) {}
  },
)
