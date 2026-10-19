migrate(
  (app) => {
    // 0045: Teste de $filesystem ou $files
    const docCol = app.findCollectionByNameOrId('documents')
    console.log('typeof $filesystem:', typeof $filesystem)
    console.log('typeof $files:', typeof $files)
    if (typeof $filesystem !== 'undefined') {
      console.log('keys of $filesystem:', Object.keys($filesystem))
    }
  },
  (app) => {},
)
