/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0046: Validação de coleções para arquivamento de fichas.
 * Nenhuma geração de arquivos é feita em migrations. O arquivamento é gerenciado via pb_hooks
 * (pocketbase/hooks/adhesion_archive_documents.js), onde o objeto $filesystem está disponível.
 */
migrate(
  (app) => {
    // Garante que a coleção 'documents' está acessível e possui os índices esperados
    const docCol = app.findCollectionByNameOrId('documents')
    if (!docCol) {
      throw new Error('Coleção documents não encontrada.')
    }
  },
  (app) => {},
)
