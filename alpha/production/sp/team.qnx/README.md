# You will need credentials to access MAYA network
# Observe that this SP can be run on any device supporting the necessary libraries

# HSG Solver Service Point (`solver_sp`) — QNX Neutrino / QEMU Build, Deployment & Architecture Guide

C++17 MAYA / TDPnet Service Point running the deterministic $4 \times 3$ spatial `Solver` on **QNX Neutrino / QEMU** (`aarch64le` or `x86_64`), connecting to `ws://213.199.58.37:5000` as `address.hsg.maya.4da`.

---

## 1. Repository & Directory Structure

```text
sp/
├── maya/
│   ├── packet.hpp      # TDPnet 4-part packet framing (Channel, Status, Peering, Transformer)
│   ├── helper.hpp      # Signal & Data packet builders (Packeter)
│   └── tdpnet.hpp      # Dual ws:// and wss:// WebSocket client & StandardSession
├── config.hpp          # System credentials & router endpoint (mirrors config.js)
├── system.hpp          # Service Point session base class
├── solver.hpp          # Zero-allocation C++17 HSG spatial solver engine
├── main.cpp            # SolverServicePoint entry point (mirrors index.js)
└── README.md

```

---

## 2. Host Prerequisites & Required APIs

Ensure the QNX Software Development Platform (**SDP 7.1** or **SDP 8.0**) is installed on your Linux build machine and source its environment:

```bash
source ~/qnx710/qnxsdp-env.sh
# or for SDP 8.0:
# source ~/qnx800/qnxsdp-env.sh

```

### Required C++ Libraries

| API / Capability | Library | Link Flag | Purpose |
| --- | --- | --- | --- |
| **WebSocket + Async I/O** | **Boost.Beast & Boost.Asio** | Header-only (`-lboost_system`) | Non-blocking WebSocket transport (`ws://` and `wss://`) for TDPnet router |
| **JSON Serialization** | **Boost.JSON** | `-lboost_json` | Parsing `FieldState` / `suggest_target` payloads and serializing `SolverMove` |
| **TLS / Cryptography** | **OpenSSL** | `-lssl -lcrypto` | Included in QNX SDP sysroot; required for `wss://` TLS support |
| **QNX Network Stack** | **QNX Socket Library** | `-lsocket` | Native QNX POSIX/BSD sockets (`io-pkt` / `io-sock`) required by Boost.Asio |

### Building Boost (`system` & `json`) for QNX (If Not Already in `$QNX_TARGET`)

1. **Download and bootstrap Boost ($\ge$ 1.75) on your Linux build host:**
```bash
wget [https://archives.boost.io/release/1.84.0/source/boost_1_84_0.tar.bz2](https://archives.boost.io/release/1.84.0/source/boost_1_84_0.tar.bz2)
tar -xjf boost_1_84_0.tar.bz2
cd boost_1_84_0
./bootstrap.sh --with-libraries=system,json

```


2. **Configure QNX toolsets in `project-config.jam` (or `~/user-config.jam`):**
```jam
using qcc : 8.3.0_aarch64le : qcc : <compileflags>"-Vgcc_ntoaarch64le -std=c++17" <linkflags>"-Vgcc_ntoaarch64le" ;
using qcc : 8.3.0_x86_64    : qcc : <compileflags>"-Vgcc_ntox86_64 -std=c++17"    <linkflags>"-Vgcc_ntox86_64" ;

```


3. **Cross-compile and install into `$QNX_TARGET`:**
```bash
# For ARM64 QNX QEMU (aarch64le):
./b2 toolset=qcc-8.3.0_aarch64le target-os=qnx architecture=arm address-model=64 \
     link=shared threading=multi --prefix=$QNX_TARGET/aarch64le/usr/local \
     --includedir=$QNX_TARGET/usr/include install

# For x86_64 QNX QEMU (x86_64):
./b2 toolset=qcc-8.3.0_x86_64 target-os=qnx architecture=x86 address-model=64 \
     link=shared threading=multi --prefix=$QNX_TARGET/x86_64/usr/local \
     --includedir=$QNX_TARGET/usr/include install

```



---

## 3. Configuration (`sp/config.hpp`)

`sp/config.hpp` mirrors `config.js` and defaults to your TDPnet endpoint and Service Point credentials:

```cpp
inline const SystemConfig system = {
    /* host */ "ws://213.199.58.37:5000",
    /* ssl  */ "",
    /* credential */ {
        /* accesskey */ "ACCKEY",
        /* password  */ "PASSWORD",
        /* address   */ "name.hsg.maya.4da",
        /* context   */ "{}"
    },
    /* peers */ {
        // Optional peer aliases, e.g.:
        // { "arena", "arena.hsg.maya.4da" }
    }
};

```

*(If you modify `sp/config.hpp`, re-run the `qcc` compilation command below.)*

---

## 4. Compiling `solver_sp` for QNX / QEMU

From inside the `sp/` directory, compile `main.cpp` for your target QEMU architecture:

### Option A: ARM64 QEMU (`aarch64le`)

```bash
cd sp
qcc -Vgcc_ntoaarch64le -O2 -Wall -Wextra -std=c++17 \
    -I. -I$QNX_TARGET/usr/include \
    -L$QNX_TARGET/aarch64le/usr/local/lib \
    main.cpp -o solver_sp \
    -lboost_system -lboost_json -lssl -lcrypto -lsocket

```

### Option B: x86_64 QEMU (`x86_64`)

```bash
cd sp
qcc -Vgcc_ntox86_64 -O2 -Wall -Wextra -std=c++17 \
    -I. -I$QNX_TARGET/usr/include \
    -L$QNX_TARGET/x86_64/usr/local/lib \
    main.cpp -o solver_sp \
    -lboost_system -lboost_json -lssl -lcrypto -lsocket

```

---

## 5. Deploying & Running on QNX / QEMU

### Step 1: Boot QNX in QEMU with Network Forwarding

Ensure QEMU has user-mode (`SLIRP`) or bridged networking enabled so the QNX guest can reach `213.199.58.37:5000` and accept SSH/SCP on host port `2222`:

```bash
# Example QEMU network flags:
-netdev user,id=net0,hostfwd=tcp::2222-:22 -device virtio-net-pci,netdev=net0

```

### Step 2: Copy Binary and Boost Shared Libraries to QNX

From your Linux host (`sp/` directory):

```bash
# Create target directory on QNX
ssh -p 2222 root@localhost "mkdir -p /opt/hsg/bin"

# Copy the compiled Service Point binary
scp -P 2222 solver_sp root@localhost:/opt/hsg/bin/

# Copy Boost shared libraries (replace aarch64le with x86_64 if targeting x86_64)
scp -P 2222 $QNX_TARGET/aarch64le/usr/local/lib/libboost_system.so* \
            $QNX_TARGET/aarch64le/usr/local/lib/libboost_json.so* \
            root@localhost:/usr/lib/

```

### Step 3: Verify Network Connectivity Inside QNX

Log into the QNX QEMU console (or via `ssh -p 2222 root@localhost`) and verify IP routing to the TDPnet router:

```sh
# Check assigned IP address
ifconfig

# If no IP is assigned yet, request one via DHCP:
# dhclient -nw wm0   (or vtnet0 depending on NIC driver)

# Verify reachability of the TDPnet router
ping -c 3 213.199.58.37

```

### Step 4: Start the Service Point

```sh
chmod +x /opt/hsg/bin/solver_sp
/opt/hsg/bin/solver_sp

```

Expected startup output once authenticated with the TDPnet router:

```text
[SP] granted: {"address":"address.hsg.maya.4da",...}

```

---

## 6. TDPnet Wire Protocol & Messaging Primitives

`SolverServicePoint` subclasses `maya::System` (`StandardSession`) and communicates over WebSocket JSON envelopes (`{"id":"signal|data","data":"<packet>"}`) using the 4-part newline-delimited TDPnet packet format (`channel\nstatus\npeering\ntransformer\ndata`).

### Messaging API

* **`request`:** `this->request(this->address(), to_address, "request_id", jsonData)`
* **`response`:** `this->response(packet, "request_id", jsonData)` (flips `from` $\leftrightarrow$ `to`, sets `subject` to `"response:<id>"`, clears signal flag, and transmits via `sendData`)
* **`notify`:** `this->notify(this->address(), to_address, "event_id", jsonData)`

### Supported Subjects (`arena.hsg.maya.4da`)

| Subject | Inbound Payload Example | Action & Reply (`response:<id>`) |
| --- | --- | --- |
| `request:check` | `{}` | Replies with `{"status":"ok","time":<epoch_ms>}` |
| `request:suggest_target` | `{"col":2,"row":1}` | Sets Playmaker target attractor and replies `{"accepted":true}` |
| `request:solve` | `{"tick":1,"possession":"home","ball":{"col":1,"row":1},"home":[...],"away":[...]}` | Executes deterministic $4 \times 3$ `solver_.step(state)` and replies with `{"hasBallAction":true,"nextBall":{...},"nextFormation":[...]}` |
| `event:suggest_target` | `{"col":2,"row":1}` | Updates Playmaker target attractor asynchronously (no reply) |

```

```