// Reviewed public JSON bytes from docs, including final LF. No images or raw validator logs.
export const camriValidationText = `{
  "coverage": {
    "bytes": 23343133,
    "controlsOutsideBids": 3,
    "files": 66,
    "images": 32,
    "inputFilesStable": true,
    "matchedLegacyKeys": 32,
    "materializedSha256": "956f20104e14fe856d6f690f23bdd1735c03e0a40ebfd420ae731fa994b11921",
    "sessionLabels": 2,
    "subjectCodes": 16
  },
  "decision": "complete-no-errors",
  "independentStructure": {
    "gzipFailure": 0,
    "gzipValid": 32,
    "headerFailure": 0,
    "lengthMismatch": 0,
    "nifti1": 32,
    "nifti2": 0
  },
  "negativeControl": {
    "exitCode": 16,
    "peakKiB": 128876,
    "unreadableHeaderErrors": 1,
    "wallMillis": 2300.399
  },
  "planSha256": "2a837097c8d738bc1cfb06fa55014095d2464945cbf3f3cf0cf7679c94f11896",
  "processingCleared": false,
  "schema": "cerebro-camri-bids-validation-v1",
  "scope": "nonhuman-release-validation-only",
  "source": {
    "accession": "ds002868",
    "commit": "19ea7dca900d73a1920998a0d8aa59ac5751a669",
    "declaredBidsVersion": "1.0.1",
    "metadataSha256": "d11dc79c2ed7a0ce95b6426db361d45bef474936dd2f3607ce372414ec34359a",
    "publisherSha256": false,
    "sourceKeys": "MD5E",
    "tag": "1.0.1"
  },
  "validator": {
    "deno": "2.5.6",
    "denoSha256": "af311da844fc9898be927f0ebc271057bebce4b4ea53287b45fd44b795bc37e5",
    "errors": {},
    "exitCode": 0,
    "matchesDeclaredBidsVersion": false,
    "matchingFindings": true,
    "niftiHeaderChecks": true,
    "runs": [
      {
        "exitCode": 0,
        "peakKiB": 134160,
        "wallMillis": 4662.012
      },
      {
        "exitCode": 0,
        "peakKiB": 138632,
        "wallMillis": 2426.841
      }
    ],
    "schemaBidsVersion": "1.11.2",
    "schemaVersion": "2.0.1",
    "scriptSha256": "2f372d9e4ef9d99537323ed5315c71e8eea2ed99d3a492f6a6c8f5f6f31bdedb",
    "version": "3.1.1",
    "warnings": {
      "JSON_KEY_RECOMMENDED": 3,
      "README_FILE_MISSING": 1,
      "SIDECAR_KEY_RECOMMENDED": 640
    },
    "wheelSha256": "45e37e791f4fec10fd421055b7252171284a36dbdd368848b211f9b4f22fc415"
  }
}
`;
export const bidsToolchainText = `{
  "checkerPython": "3.12.16",
  "checkerPythonSha256": "ffa91f4fb142089dcfe1b2b874ce8641ef1a6f55c2505b8a81ca687ed7b8e796",
  "distribution": {
    "buildSourceSha256": "6351ffaef0ed2cfbe5ecea2d64b33bee4fe47a57cef50cbf746aa3ecc82bb681",
    "lockSha256": "70eedc6a5450393a3bc34a8b72a9e4ee13067ac81ddf207eeff5ddf768637b1a",
    "mapSha256": "f18395e5bea454a6e83cf7baabdaf7308b9bee8a946a70674339a565906cae28",
    "mappedProjectFilesMatched": 53,
    "projectSourcesSha256": "aba2026dcdbe6e62ff5dc9dc3f9f278d249ae2c28d488c6ba73caccda16515fc",
    "recordEntriesChecked": 7,
    "release": "cee84e101e6d1433530d329756a80ae933a58c2e",
    "scriptSha256": "2f372d9e4ef9d99537323ed5315c71e8eea2ed99d3a492f6a6c8f5f6f31bdedb",
    "validator": "3.1.1",
    "wheelSha256": "45e37e791f4fec10fd421055b7252171284a36dbdd368848b211f9b4f22fc415"
  },
  "embeddedSchema": {
    "bidsVersion": "1.11.2",
    "dataDeclaredVersion": "1.0.1",
    "decimalSpellingsNormalized": 1,
    "declaredVersionMatches": false,
    "javascriptLiteralSha256": "6eea139a41543d0451a09a74020117fc6c5ba0dcb2946e50ff4f07911af72fcc",
    "normalizedSha256": "a0f17d0a585eecc5a2e1d66ce7d2e81d63dbb205a769db55215077f24c22f5f9",
    "sourceAndLiteralAgree": true,
    "sourceJsonSha256": "cd5e4a65f4a41cfa700a56c3f316fbd70261ce6b4c980d3b169fbbeee7177605",
    "version": "2.0.1"
  },
  "independentlyRebuilt": false,
  "invokedValidation": false,
  "localCodeFiles": 5,
  "localCodeMapSha256": "960fc6eb2de00ba8ada65d15fab137129d08259a8f94c14893827bcb72b2e5b1",
  "nativeRuntime": {
    "executableSha256": "af311da844fc9898be927f0ebc271057bebce4b4ea53287b45fd44b795bc37e5",
    "name": "deno",
    "version": "2.5.6"
  },
  "processingCleared": false,
  "schema": "cerebro-bids-toolchain-v1",
  "scope": "static-after-validation",
  "validationLauncherSha256": "2d57891d7b86271995f7df2f8301aca13ec596cf32805792a2bce21d79e10d08",
  "validationReceiptSha256": "8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e"
}
`;
