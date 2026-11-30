#!/usr/bin/env python3
"""Demo helper: act like a heavy app that needs memory.

Each Enter takes one more step of RAM and holds it. The memory is locked
(mlock), so macOS can't swap it out or compress it: it really stays in RAM.
Ctrl+C frees everything at once.

Watch the side panel's Memory bar: when free memory drops to 1 GB or less,
Hybrid sends checks to the cloud and frees Gemini Nano ("Gave way to your apps").

Usage:  python3 scripts/demo-memory-pressure.py [step_gb] [max_gb]
        defaults: 1 GB per Enter, never more than 10 GB.
"""

import ctypes
import ctypes.util
import mmap
import os
import sys

step_gb = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
max_gb = float(sys.argv[2]) if len(sys.argv) > 2 else 10.0
GB = 1024**3

libc = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True)
libc.mlock.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
libc.munlock.argtypes = [ctypes.c_void_p, ctypes.c_size_t]

blocks: list[tuple[mmap.mmap, int, int]] = []  # (mapping, address, size)


def held_gb() -> float:
    return sum(size for _, _, size in blocks) / GB


def take(size: int) -> None:
    m = mmap.mmap(-1, size)  # page-aligned, as mlock needs
    addr = ctypes.addressof(ctypes.c_char.from_buffer(m))
    if libc.mlock(addr, size) != 0:
        err = os.strerror(ctypes.get_errno())
        m.close()
        raise OSError(f"could not lock memory in RAM: {err}")
    blocks.append((m, addr, size))


def free_all() -> None:
    while blocks:
        m, addr, size = blocks.pop()
        libc.munlock(addr, size)
        del addr
        try:
            m.close()
        except BufferError:
            pass  # a ctypes view still points at it; the process exit frees it


print(f"Enter = lock {step_gb:g} GB more in RAM (max {max_gb:g} GB). Ctrl+C = free it all and quit.")
try:
    while True:
        input(f"Holding {held_gb():.2f} GB. Enter for more > ")
        size = int(min(step_gb, max_gb - held_gb()) * GB) // mmap.PAGESIZE * mmap.PAGESIZE
        if size <= 0:
            print(f"At the {max_gb:g} GB cap. Ctrl+C to free.")
            continue
        try:
            take(size)
        except OSError as e:
            print(f"Stopped: {e}. Holding what we have.")
except (KeyboardInterrupt, EOFError):
    free_all()
    print("\nFreed.")
