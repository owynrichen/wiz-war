"""GPU-free tests: transformers is mocked. Run: python -m unittest discover -s tools/comfyui/wizwar_musicgen/tests"""
import json
import os
import sys
import tempfile
import types
import unittest
from unittest import mock

import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import nodes  # noqa: E402

SR, FR = 32000, 50


class FakeModel:
    def __init__(self, channels=2):
        self.config = types.SimpleNamespace(audio_encoder=types.SimpleNamespace(sampling_rate=SR, frame_rate=FR))
        self.channels = channels
        self.calls = []

    def to(self, *_a, **_k):
        return self

    def eval(self):
        return self

    def generate(self, max_new_tokens, input_values=None, **kw):
        self.calls.append({"max_new_tokens": max_new_tokens, "prompted": input_values is not None, **kw})
        n = int(max_new_tokens * SR / FR)
        prompt = input_values.shape[-1] if input_values is not None else 0
        return torch.ones(1, self.channels, prompt + n) * len(self.calls)


class FakeProcessor:
    def __call__(self, text, audio=None, sampling_rate=None, **_):
        out = {"input_ids": torch.zeros(1, 4, dtype=torch.long)}
        if audio is not None:
            a = torch.as_tensor(audio[0])
            out["input_values"] = a.reshape(1, -1, a.shape[-1]) if a.dim() > 1 else a.reshape(1, 1, -1)
        return out


def fake_transformers(model_type="musicgen"):
    model = FakeModel()
    t = types.ModuleType("transformers")
    t.AutoConfig = mock.Mock(from_pretrained=mock.Mock(return_value=types.SimpleNamespace(model_type=model_type)))
    t.MusicgenForConditionalGeneration = mock.Mock(from_pretrained=mock.Mock(return_value=model))
    t.MusicgenMelodyForConditionalGeneration = mock.Mock(from_pretrained=mock.Mock(return_value=model))
    t.AutoProcessor = mock.Mock(from_pretrained=mock.Mock(return_value=FakeProcessor()))
    return t, model


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.makedirs(os.path.join(self.tmp.name, "musicgen-stereo-medium"))
        with open(os.path.join(self.tmp.name, "musicgen-stereo-medium", "config.json"), "w") as f:
            json.dump({}, f)
        os.makedirs(os.path.join(self.tmp.name, "not-a-model"))
        self.env = mock.patch.dict(os.environ, {"WIZWAR_MUSICGEN_DIR": self.tmp.name})
        self.env.start()
        nodes.unload_all()

    def tearDown(self):
        nodes.unload_all()
        self.env.stop()
        self.tmp.cleanup()

    def load(self, model_type="musicgen"):
        t, model = fake_transformers(model_type)
        with mock.patch.dict(sys.modules, {"transformers": t}):
            h = nodes.WizWarMusicGenLoader().load("musicgen-stereo-medium")[0]
        return h, model, t


class LoaderTests(Base):
    def test_lists_only_model_folders(self):
        self.assertEqual(nodes.list_models(), ["musicgen-stereo-medium"])
        self.assertEqual(nodes.WizWarMusicGenLoader.INPUT_TYPES()["required"]["model_name"][1]["default"], "musicgen-stereo-medium")

    def test_missing_model_error_is_clear(self):
        with self.assertRaises(FileNotFoundError) as e:
            nodes.resolve_model_dir("musicgen-large")
        self.assertIn("musicgen-large", str(e.exception))
        self.assertIn("install-musicgen.ps1", str(e.exception))

    def test_loads_locally_and_caches(self):
        h, _, t = self.load()
        kw = t.MusicgenForConditionalGeneration.from_pretrained.call_args.kwargs
        self.assertTrue(kw["local_files_only"])
        self.assertEqual(kw["torch_dtype"], torch.float32)  # no CUDA here; fp16 on CUDA
        self.assertEqual(h["sample_rate"], SR)
        with mock.patch.dict(sys.modules, {"transformers": t}):
            self.assertIs(nodes.load_model("musicgen-stereo-medium"), h)
            self.assertIsNot(nodes.load_model("musicgen-stereo-medium", force_reload=True), h)

    def test_fp16_on_cuda(self):
        t, _ = fake_transformers()
        with mock.patch.dict(sys.modules, {"transformers": t}), mock.patch.object(nodes, "_device", return_value="cuda"):
            h = nodes.load_model("musicgen-stereo-medium")
        self.assertEqual(h["dtype"], torch.float16)

    def test_melody_class(self):
        _, _, t = self.load("musicgen_melody")
        t.MusicgenMelodyForConditionalGeneration.from_pretrained.assert_called_once()


class GenerateTests(Base):
    def gen(self, h, duration, **kw):
        args = dict(prompt="dungeon", duration=duration, seed=1, guidance_scale=3.0, temperature=1.0, top_k=250)
        args.update(kw)
        return nodes.WizWarMusicGenGenerate().generate(h, **args)[0]

    def test_native_audio_and_unloads(self):
        h, model, _ = self.load()
        with mock.patch.object(nodes, "_empty_cache") as empty:
            audio = self.gen(h, 12)
        self.assertEqual(set(audio), {"waveform", "sample_rate"})
        self.assertEqual(tuple(audio["waveform"].shape), (1, 2, 12 * SR))
        self.assertEqual(audio["waveform"].dtype, torch.float32)
        self.assertEqual(model.calls[0]["max_new_tokens"], 12 * FR)
        self.assertEqual(model.calls[0]["top_k"], 250)
        empty.assert_called()
        self.assertEqual(nodes._CACHE, {})

    def test_keep_loaded(self):
        h, _, _ = self.load()
        self.gen(h, 5, keep_loaded=True)
        self.assertEqual(len(nodes._CACHE), 1)

    def test_continuation_windows(self):
        h, model, _ = self.load()
        audio = self.gen(h, 70)
        self.assertEqual(tuple(audio["waveform"].shape), (1, 2, 70 * SR))
        self.assertEqual([c["max_new_tokens"] for c in model.calls], [30 * FR, 20 * FR, 20 * FR])
        self.assertEqual([c["prompted"] for c in model.calls], [False, True, True])
        w = audio["waveform"][0, 0]
        self.assertEqual(w[0].item(), 1)
        self.assertEqual(w[30 * SR].item(), 2)  # prompt audio stripped, continuation appended
        self.assertEqual(w[-1].item(), 3)

    def test_melody_requires_melody_model(self):
        h, _, _ = self.load()
        with self.assertRaises(ValueError):
            self.gen(h, 5, melody={"waveform": torch.zeros(1, 2, 44100), "sample_rate": 44100})

    def test_melody_model_takes_audio(self):
        h, model, _ = self.load("musicgen_melody")
        audio = self.gen(h, 40, melody={"waveform": torch.zeros(1, 2, 44100 * 40), "sample_rate": 44100})
        self.assertEqual(tuple(audio["waveform"].shape), (1, 2, 40 * SR))
        self.assertTrue(all(c["prompted"] for c in model.calls))

    def test_empty_prompt(self):
        h, _, _ = self.load()
        with self.assertRaises(ValueError):
            self.gen(h, 5, prompt="  ")




class SiblingRootsTest(unittest.TestCase):
    """ComfyUI Desktop: models in <base>/musicgen are found beside the registered checkpoints folder."""

    def test_musicgen_beside_registered_folders(self):
        with tempfile.TemporaryDirectory() as base:
            fp = types.SimpleNamespace(
                models_dir=os.path.join(base, "builtin"),
                folder_names_and_paths={
                    "checkpoints": ([os.path.join(base, "models", "checkpoints")], set()),
                    "text_encoders": ([os.path.join(base, "models", "text_encoders") + os.sep], set()),
                },
            )
            with mock.patch.object(nodes, "folder_paths", fp):
                nodes._register_folder()
                roots = fp.folder_names_and_paths["musicgen"][0]
            self.assertIn(os.path.join(base, "builtin", "musicgen"), roots)
            self.assertIn(os.path.join(base, "models", "musicgen"), roots)
            self.assertEqual(len(roots), len(set(roots)))


if __name__ == "__main__":
    unittest.main()
