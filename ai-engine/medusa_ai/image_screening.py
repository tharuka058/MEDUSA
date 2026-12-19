"""Pinned CPU face-image model. No downloads or filesystem writes at inference time."""

import asyncio
from functools import lru_cache
from hashlib import file_digest
from io import BytesIO
import os
from pathlib import Path
from threading import Lock

REVISION = "2a766f25def3f394fc6c7a4ebe638ee99b7472ff"
MODEL_VERSION = f"hybrid-{REVISION[:12]}-screen-v2"
REPOSITORY = "nihal4/Deep_Fake_Hybrid_Model"
ARTIFACTS = {
    "deepfake_hybrid_final.onnx": "1c0fb3da21885911398ec6c7b6f9d3053a90ce25a2bcd1a8602fa9ed94076693",
    "deepfake_hybrid_final.onnx.data": "a5a9916ef2bc4c49c927592f7add4d328f5a85ce55fc8408f393e25e7f164267",
}
MAX_BYTES = 5 * 1024 * 1024
execution = Lock()
# An experimental abstention rule, not a calibrated authenticity probability.
MIN_CLASS_MARGIN = 0.20


def screening_category(outputs):
    """Require a clear, consistent signal across original and mirrored views."""
    import numpy as np

    arrays = [np.asarray(output, dtype=np.float64) for output in outputs]
    if len(arrays) != 2:
        raise ModelUnavailable("Two model views are required")
    for logits in arrays:
        if logits.shape != (1, 2) or not np.isfinite(logits).all():
            raise ModelUnavailable("Model output was unavailable")
    votes = []
    for logits in arrays:
        shifted = logits[0] - logits[0].max()
        scores = np.exp(shifted)
        scores /= scores.sum()
        if abs(float(scores[0] - scores[1])) < MIN_CLASS_MARGIN:
            return "model_inconclusive"
        votes.append(int(scores.argmax()))
    if len(votes) != 2 or votes[0] != votes[1]:
        return "model_inconclusive"
    return "model_manipulation_signal" if votes[0] == 0 else "model_lower_signal"


class ModelUnavailable(RuntimeError):
    pass


class InvalidImage(ValueError):
    pass


def model_dir():
    return os.environ.get("MEDUSA_IMAGE_MODEL_DIR")


def ready_files():
    return bool(model_dir() and all((Path(model_dir()) / name).is_file() for name in ARTIFACTS))


@lru_cache(maxsize=1)
def runtime(directory):
    import onnxruntime

    folder = Path(directory)
    for filename, digest in ARTIFACTS.items():
        with (folder / filename).open("rb") as stream:
            if file_digest(stream, "sha256").hexdigest() != digest:
                raise ModelUnavailable("Model checksum mismatch")
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    return onnxruntime.InferenceSession(str(folder / next(iter(ARTIFACTS))), sess_options=options,
                                        providers=["CPUExecutionProvider"])


def image_tensor(raw):
    import numpy as np
    from PIL import Image, ImageOps

    if not 0 < len(raw) <= MAX_BYTES:
        raise InvalidImage("Unsupported image size")
    try:
        with Image.open(BytesIO(raw), formats=["PNG", "JPEG"]) as image:
            if not 64 <= min(image.size) or image.width * image.height > 12_000_000 or getattr(image, "n_frames", 1) != 1:
                raise InvalidImage("Unsupported dimensions or animated image")
            with ImageOps.exif_transpose(image) as oriented:
                with oriented.convert("RGB").resize((260, 260), Image.Resampling.BICUBIC) as resized:
                    rgb = np.asarray(resized, dtype=np.float32) / np.float32(255)
    except (OSError, SyntaxError, Image.DecompressionBombError) as failure:
        raise InvalidImage("Invalid PNG or JPEG") from failure
    rgb = (rgb - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
    return np.ascontiguousarray(rgb.transpose(2, 0, 1)[None, ...])


def classify(raw):
    import numpy as np

    if not execution.acquire(blocking=False):
        raise ModelUnavailable("Image model is busy")
    try:
        tensor = image_tensor(raw)
        if not ready_files():
            raise ModelUnavailable("Configured model files are unavailable")
        try:
            session = runtime(model_dir())
            input_name = session.get_inputs()[0].name
            outputs = [session.run(None, {input_name: view})[0] for view in (
                tensor, np.ascontiguousarray(tensor[:, :, :, ::-1]),
            )]
            label = screening_category(outputs)
        except Exception as failure:
            raise ModelUnavailable("Image analysis unavailable") from failure
        return [{"category": label, "messages": []}]
    finally:
        execution.release()


async def image_inference(data):
    return await asyncio.to_thread(classify, data["image"])
