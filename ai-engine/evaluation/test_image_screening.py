"""Screening behavior tests; synthetic logits do not measure model accuracy."""

from io import BytesIO

import numpy as np
from PIL import Image
import pytest

from medusa_ai import image_screening as screening


@pytest.mark.parametrize("format", ["JPEG", "PNG"])
def test_supported_still_images_preprocess_without_animation_metadata(format):
    buffer = BytesIO()
    with Image.new("RGB", (96, 96), "pink") as image:
        image.save(buffer, format)
    tensor = screening.image_tensor(buffer.getvalue())
    assert tensor.shape == (1, 3, 260, 260)
    assert tensor.dtype == np.float32
    assert np.isfinite(tensor).all()


def test_animated_png_is_still_rejected():
    buffer = BytesIO()
    with Image.new("RGB", (96, 96), "pink") as first, Image.new("RGB", (96, 96), "blue") as second:
        first.save(buffer, "PNG", save_all=True, append_images=[second], duration=100, loop=0)
    with pytest.raises(screening.InvalidImage):
        screening.image_tensor(buffer.getvalue())


@pytest.mark.parametrize("outputs, expected", [
    ([[[4, 0]], [[3, 0]]], "model_manipulation_signal"),
    ([[[0, 4]], [[0, 3]]], "model_lower_signal"),
    ([[[4, 0]], [[0, 4]]], "model_inconclusive"),
    ([[[0, 0]], [[4, 0]]], "model_inconclusive"),
    ([[[4, 0]], [[0.1, 0]]], "model_inconclusive"),
])
def test_screening_requires_clear_consistent_views(outputs, expected):
    assert screening.screening_category(outputs) == expected


@pytest.mark.parametrize("outputs", [
    [[[4, 0]]],
    [[[4, 0]], [[float("nan"), 0]]],
    [[[0, 0]], [[float("inf"), 0]]],
    [[[4, 0]], [[1, 2, 3]]],
])
def test_invalid_output_is_unavailable_not_an_authentic_result(outputs):
    with pytest.raises(screening.ModelUnavailable):
        screening.screening_category(outputs)


def test_classify_checks_original_and_mirrored_tensor(monkeypatch):
    tensor = np.arange(12, dtype=np.float32).reshape(1, 3, 2, 2)
    seen = []

    class Session:
        def get_inputs(self):
            return [type("Input", (), {"name": "image"})()]

        def run(self, _, inputs):
            seen.append(inputs["image"].copy())
            return [np.array([[4, 0]] if len(seen) == 1 else [[0, 4]])]

    monkeypatch.setattr(screening, "image_tensor", lambda _: tensor)
    monkeypatch.setattr(screening, "ready_files", lambda: True)
    monkeypatch.setattr(screening, "runtime", lambda _: Session())
    assert screening.classify(b"synthetic") == [{"category": "model_inconclusive", "messages": []}]
    np.testing.assert_array_equal(seen[0], tensor)
    np.testing.assert_array_equal(seen[1], tensor[:, :, :, ::-1])
    assert not screening.execution.locked()


def test_missing_model_stays_unavailable_and_releases_execution_lock(monkeypatch):
    monkeypatch.setattr(screening, "image_tensor", lambda _: np.zeros((1, 3, 2, 2)))
    monkeypatch.setattr(screening, "ready_files", lambda: False)
    with pytest.raises(screening.ModelUnavailable):
        screening.classify(b"synthetic")
    assert not screening.execution.locked()
