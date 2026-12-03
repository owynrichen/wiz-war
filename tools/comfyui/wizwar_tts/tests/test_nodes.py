"""GPU-free tests: the worker runs for real as a subprocess (this Python) with WIZWAR_TTS_FAKE=1, so no model loads.
Run: python -m unittest discover -s tools/comfyui/wizwar_tts/tests"""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import nodes  # noqa: E402


def audio(seconds=6.0, sr=24000):
    t = np.arange(int(seconds * sr), dtype=np.float32) / sr
    w = (0.2 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)[None, None]
    try:
        import torch

        w = torch.from_numpy(w)
    except ImportError:
        pass
    return {"waveform": w, "sample_rate": sr}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        r = self.tmp.name
        os.makedirs(os.path.join(r, "chatterbox"))
        open(os.path.join(r, "chatterbox", "t3_cfg.safetensors"), "w").close()
        for name, mt in (("parler-tts-mini-v1.1", "parler_tts"), ("whisper-base.en", "whisper"), ("junk", "bert")):
            os.makedirs(os.path.join(r, name))
            with open(os.path.join(r, name, "config.json"), "w") as f:
                json.dump({"model_type": mt}, f)
        os.makedirs(os.path.join(r, "voices"))
        open(os.path.join(r, "voices", "sage.wav"), "w").close()
        open(os.path.join(r, "voices", "notes.txt"), "w").close()
        self.env = mock.patch.dict(os.environ, {
            "WIZWAR_TTS_DIR": r, "WIZWAR_TTS_PYTHON": sys.executable, "WIZWAR_TTS_FAKE": "1"})
        self.env.start()

    def tearDown(self):
        nodes.unload_all()
        self.env.stop()
        self.tmp.cleanup()


class FolderTests(Base):
    def test_models_by_engine(self):
        self.assertEqual(nodes.list_models("chatterbox"), ["chatterbox"])
        self.assertEqual(nodes.list_models("parler"), ["parler-tts-mini-v1.1"])
        self.assertEqual(nodes.list_models("whisper"), ["whisper-base.en"])

    def test_voices(self):
        self.assertEqual(nodes.list_voices(), ["sage.wav"])
        self.assertEqual(nodes.WizWarTTSVoice().load("sage.wav")[0]["ref"],
                         os.path.join(self.tmp.name, "voices", "sage.wav"))
        self.assertIsNone(nodes.WizWarTTSVoice().load("(default voice)")[0]["ref"])

    def test_missing_model_error_is_clear(self):
        with self.assertRaises(FileNotFoundError) as e:
            nodes.resolve_model("parler-tts-large-v1", "parler")
        self.assertIn("install-tts.ps1", str(e.exception))

    def test_missing_venv_error_is_clear(self):
        with mock.patch.dict(os.environ, {"WIZWAR_TTS_PYTHON": ""}):
            with self.assertRaises(FileNotFoundError) as e:
                nodes.env_python("parler")
        self.assertIn("envs/parler", str(e.exception))

    def test_wav_roundtrip(self):
        p = os.path.join(self.tmp.name, "a.wav")
        nodes.write_wav(p, audio(1.0))
        a = nodes.read_wav(p)
        self.assertEqual(a["sample_rate"], 24000)
        self.assertEqual(tuple(a["waveform"].shape), (1, 1, 24000))
        self.assertAlmostEqual(float(a["waveform"].max()), 0.2, places=2)


class WorkerTests(Base):
    def test_speak_returns_audio_and_stops_worker(self):
        voice = nodes.WizWarTTSVoice().load("(default voice)")[0]
        a = nodes.WizWarTTSSpeak().speak(voice, "chatterbox", "Welcome, apprentice!", 0.6, 0.4, 0.8, 1.0, 7)[0]
        self.assertEqual(a["sample_rate"], 24000)
        self.assertGreater(a["waveform"].shape[-1], 24000)
        self.assertEqual(nodes._WORKERS, {})

    def test_keep_loaded_reuses_worker(self):
        voice = nodes.WizWarTTSVoice().load("(default voice)")[0]
        nodes.WizWarTTSSpeak().speak(voice, "chatterbox", "One.", 0.5, 0.5, 0.8, 1.0, 1, keep_loaded=True)
        w = nodes._WORKERS["chatterbox"]
        nodes.WizWarTTSSpeak().speak(voice, "chatterbox", "Two.", 0.5, 0.5, 0.8, 1.0, 1, keep_loaded=True)
        self.assertIs(nodes._WORKERS["chatterbox"], w)
        nodes.WizWarTTSUnload().unload()
        self.assertEqual(nodes._WORKERS, {})

    def test_audio_input_reference(self):
        v = nodes.WizWarTTSVoice().load("(default voice)", audio=audio(6.0))[0]
        self.assertTrue(os.path.isfile(v["ref"]))
        with self.assertRaises(ValueError):
            nodes.WizWarTTSVoice().load("(default voice)", audio=audio(1.0))

    def test_design_and_align(self):
        a = nodes.WizWarTTSDesign().design("parler-tts-mini-v1.1", "an old wizard", "Hello there.", 3)[0]
        j = json.loads(nodes.WizWarTTSAlign().align(a, "whisper-base.en", "Hello there.")[0])
        self.assertEqual([w["word"] for w in j["words"]], ["Hello", "there."])
        self.assertGreater(j["duration"], 0.5)
        self.assertEqual(nodes.WizWarTTSText().show("x"), {"ui": {"text": ["x"]}})

    def test_worker_errors_are_reported(self):
        voice = {"ref": None}
        with self.assertRaises(ValueError):
            nodes.WizWarTTSSpeak().speak(voice, "chatterbox", "  ", 0.5, 0.5, 0.8, 1.0, 1)
        w = nodes.worker("chatterbox")
        with self.assertRaises(nodes.WorkerError) as e:
            w.call({"op": "nope"})
        self.assertIn("unknown op", str(e.exception))

    def test_dead_worker_is_reported_with_log(self):
        with mock.patch.dict(os.environ, {"WIZWAR_TTS_PYTHON": sys.executable}):
            w = nodes.worker("chatterbox")
            w.proc.kill()
            w.proc.wait()
            with self.assertRaises(nodes.WorkerError) as e:
                w.call({"op": "ping"})
        self.assertIn("exited", str(e.exception))


if __name__ == "__main__":
    unittest.main()
