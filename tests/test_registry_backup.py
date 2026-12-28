import datetime as dt
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from registry_backup import encrypt_backup, decrypt_restore
from research_registry import register, verify, database

class BackupRestoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name) / "private"
        self.folder.mkdir(mode=0o700)
        self.db = self.folder / "registry.sqlite"
        self.key1 = bytes.fromhex("10" * 32)
        self.key2 = bytes.fromhex("20" * 32)
        day = dt.date.today().isoformat()
        review = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds000001",
                      version="1.0.0", commit="a"*40,
                      sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
                      license="CC0-1.0", publicSnapshot=True, privacyCleared=True,
                      commercialUseCleared=True, restrictions="none", purpose="local-processing",
                      processingCleared=True, permittedModalities=["eeg"], reviewer="synthetic-reviewer",
                      reviewedOn=day, expiresOn=day)
        report = dict(schema="cerebro-public-bids-processing-v1", classification="public-reviewed",
                      scope="approved-local-aggregate-only", modality="eeg", dataset=dict(repository="openneuro",
                      accession="ds000001", version="1.0.0", commit="a"*40, license="CC0-1.0"),
                      review=dict(reviewer="synthetic-reviewer", date=day, expires=day),
                      method="cerbro-bids-descriptive-v1", inputFiles=1,
                      validatorExecutableSha256="b"*64, inputContentSetSha256="c"*64, resultsSha256="d"*64,
                      aggregateResults=dict(fileCount=1, descriptors=dict(channels=dict(mean=2,n=1))))
        register(self.db, report, review, self.key1)

    def test_encrypted_snapshot_restore_with_no_overwrite_and_tamper_detection(self):
        archive = self.folder / 'one.backup'
        self.assertFalse(archive.exists())
        self.assertGreater(encrypt_backup(self.db, archive, mac_key=self.key1, encryption_key=self.key2)['encryptedBytes'], 100)
        self.assertNotIn(b'SQLite format 3', archive.read_bytes())
        with self.assertRaises(ValueError):
            encrypt_backup(self.db, archive, mac_key=self.key1, encryption_key=self.key2)
        output = self.folder / 'restored.sqlite'
        status = decrypt_restore(archive, output, mac_key=self.key1, encryption_key=self.key2)
        self.assertEqual(status['events'], 1)
        with database(output) as db:
            self.assertEqual(verify(db, self.key1)['integrity'],'passed')
        with self.assertRaises(ValueError):
            decrypt_restore(archive, output, mac_key=self.key1, encryption_key=self.key2)
        # A constant replacement can equal the original random byte.
        original = archive.read_bytes()
        modified = bytearray(original)
        modified[-1] ^= 1
        archive.write_bytes(modified)
        self.assertNotEqual(original, archive.read_bytes())
        with self.assertRaises(Exception):
            decrypt_restore(archive, self.folder / 'tampered.sqlite', mac_key=self.key1, encryption_key=self.key2)
        self.assertFalse((self.folder / 'tampered.sqlite').exists())

    def test_refuses_symlinked_backup_sources(self):
        archive = self.folder / 'three.backup'
        encrypt_backup(self.db,archive,mac_key=self.key1,encryption_key=self.key2)
        link = self.folder / 'linked.backup'
        link.symlink_to(archive)
        with self.assertRaises(ValueError):
            decrypt_restore(link,self.folder/'no-restore.sqlite',mac_key=self.key1,encryption_key=self.key2)
        self.assertFalse((self.folder/'no-restore.sqlite').exists())

    def test_independent_key_required_and_wrong_key_fails(self):
        archive = self.folder / 'two.backup'
        with self.assertRaises(ValueError):
            encrypt_backup(self.db,archive,mac_key=self.key1,encryption_key=self.key1)
        encrypt_backup(self.db,archive,mac_key=self.key1,encryption_key=self.key2)
        with self.assertRaises(Exception):
            decrypt_restore(archive,self.folder/'bad.sqlite',mac_key=self.key1,encryption_key=bytes.fromhex('30'*32))

if __name__ == '__main__':
    unittest.main()
