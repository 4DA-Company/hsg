// packet.hpp
#pragma once

#include <chrono>
#include <cstdint>
#include <cstdio>
#include <sstream>
#include <string>
#include <vector>

namespace maya {

class BitVector {
public:
    std::vector<uint8_t> path;

    BitVector() = default;
    explicit BitVector(const std::string& hex) {
        if (hex.empty()) return;
        std::string str = (hex.size() % 2 != 0) ? ("0" + hex) : hex;
        size_t size = str.size() / 2;
        path.resize(size, 0);
        for (size_t i = 0; i < size; ++i) {
            path[i] = static_cast<uint8_t>(std::stoul(str.substr(i * 2, 2), nullptr, 16));
        }
    }

    bool marked(size_t index) const {
        size_t byteIndex = index / 8;
        int bitIndex = 7 - static_cast<int>(index % 8);
        if (byteIndex >= path.size()) return false;
        return (path[byteIndex] & (1u << bitIndex)) != 0;
    }

    void mark(size_t index) {
        size_t byteIndex = index / 8;
        int bitIndex = 7 - static_cast<int>(index % 8);
        if (byteIndex >= path.size()) {
            path.resize(byteIndex + 1, 0);
        }
        path[byteIndex] |= static_cast<uint8_t>(1u << bitIndex);
    }

    std::string toString() const {
        std::string out;
        char buf[4];
        for (uint8_t b : path) {
            std::snprintf(buf, sizeof(buf), "%02X", b);
            out += buf;
        }
        return out;
    }
};

class Channel {
public:
    BitVector path;
    int layer{0};
    int signal{0};

    Channel() = default;
    Channel(const std::string& pathHex, int layer_, int signal_)
        : path(pathHex), layer(layer_), signal(signal_) {}

    bool marked(size_t id) const { return path.marked(id); }
    void mark(size_t id) { path.mark(id); }
    bool above(int l) const { return layer > l; }

    std::string toString() const {
        return path.toString() + "|" + std::to_string(layer) + "|" + std::to_string(signal);
    }

    static Channel create(const std::string& pathHex, int layer, int signal) {
        return Channel(pathHex, layer, signal);
    }

    static Channel fromString(const std::string& data) {
        size_t p1 = data.find('|');
        size_t p2 = data.find('|', p1 + 1);
        std::string pathStr = (p1 == std::string::npos) ? "" : data.substr(0, p1);
        int l = (p1 == std::string::npos) ? 0 : std::stoi(data.substr(p1 + 1, p2 - p1 - 1));
        int s = (p2 == std::string::npos) ? 0 : std::stoi(data.substr(p2 + 1));
        return Channel(pathStr, l, s);
    }
};

class Status {
public:
    int age{0};
    std::string health{"0000"};

    Status() = default;
    Status(int age_, std::string health_) : age(age_), health(std::move(health_)) {}

    bool tooOld(int maxAge) const { return age > maxAge; }
    bool ill(const std::string& pattern) const { return health != pattern; }
    void getOlder(int inc = 1) { age += inc; }

    std::string toString() const {
        return std::to_string(age) + "|" + health;
    }

    static Status fromString(const std::string& data) {
        size_t p = data.find('|');
        if (p == std::string::npos) return Status(0, "0000");
        return Status(std::stoi(data.substr(0, p)), data.substr(p + 1));
    }
};

class Peering {
public:
    int64_t timestamp{0};
    std::string from;
    std::string to;
    std::string subject;

    Peering() = default;
    Peering(std::string from_, std::string to_, std::string subject_, int64_t ts = 0)
        : timestamp(ts ? ts : nowMicros()),
          from(std::move(from_)),
          to(std::move(to_)),
          subject(std::move(subject_)) {}

    static int64_t nowMicros() {
        using namespace std::chrono;
        return duration_cast<microseconds>(system_clock::now().time_since_epoch()).count();
    }

    std::string toString() const {
        return std::to_string(timestamp) + " " + from + " " + to + " " + subject;
    }

    static Peering fromString(const std::string& data) {
        std::istringstream iss(data);
        int64_t ts = 0;
        std::string f, t, subj;
        iss >> ts >> f >> t >> subj;
        return Peering(f, t, subj, ts);
    }
};

class Transformer {
public:
    int pointer{0};
    std::vector<uint8_t> operators;
    std::string data;

    Transformer() = default;
    Transformer(int ptr, std::vector<uint8_t> ops, std::string payload)
        : pointer(ptr), operators(std::move(ops)), data(std::move(payload)) {}

    int shift(int delta = 1) {
        int p = pointer + delta;
        if (p >= 0 && p < static_cast<int>(operators.size())) {
            pointer = p;
        }
        return pointer;
    }

    void apply() { shift(); }

    std::string toString() const {
        std::string opsStr;
        for (size_t i = 0; i < operators.size(); ++i) {
            if (i > 0) opsStr += ",";
            opsStr += std::to_string(operators[i]);
        }
        return std::to_string(pointer) + "|" + opsStr + "\n" + data;
    }

    static Transformer fromStrings(const std::vector<std::string>& lines) {
        if (lines.empty()) return Transformer();
        const std::string& meta = lines[0];
        size_t sep = meta.find('|');
        int ptr = (sep == std::string::npos) ? 0 : std::stoi(meta.substr(0, sep));
        std::vector<uint8_t> ops;
        if (sep != std::string::npos) {
            std::stringstream ss(meta.substr(sep + 1));
            std::string item;
            while (std::getline(ss, item, ',')) {
                if (!item.empty()) ops.push_back(static_cast<uint8_t>(std::stoi(item)));
            }
        }
        std::string payload;
        for (size_t i = 1; i < lines.size(); ++i) {
            if (i > 1) payload += "\n";
            payload += lines[i];
        }
        return Transformer(ptr, std::move(ops), std::move(payload));
    }
};

class Packet {
public:
    Channel channel;
    Status status;
    Peering peering;
    Transformer transformer;
    char separator{'\n'};

    Packet() = default;
    Packet(Channel ch, Status st, Peering pr, Transformer tr)
        : channel(std::move(ch)),
          status(std::move(st)),
          peering(std::move(pr)),
          transformer(std::move(tr)) {}

    std::string toString() const {
        return channel.toString() + separator +
               status.toString() + separator +
               peering.toString() + separator +
               transformer.toString();
    }

    static Packet fromString(const std::string& raw, char sep = '\n') {
        std::vector<std::string> parts;
        std::stringstream ss(raw);
        std::string line;
        while (std::getline(ss, line, sep)) {
            parts.push_back(line);
        }
        Channel ch = parts.size() > 0 ? Channel::fromString(parts[0]) : Channel();
        Status st  = parts.size() > 1 ? Status::fromString(parts[1])  : Status();
        Peering pr = parts.size() > 2 ? Peering::fromString(parts[2]) : Peering();
        std::vector<std::string> trLines;
        if (parts.size() > 3) {
            trLines.assign(parts.begin() + 3, parts.end());
        }
        Transformer tr = Transformer::fromStrings(trLines);
        return Packet(std::move(ch), std::move(st), std::move(pr), std::move(tr));
    }
};

} // namespace maya