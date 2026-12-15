// helper.hpp
#pragma once

#include "packet.hpp"
#include <string>
#include <vector>

namespace maya {

class Packeter {
public:
    static std::string createSignal(
        const std::string& from,
        const std::string& to,
        const std::string& data,
        const std::string& subject,
        const std::vector<uint8_t>& operators = {0},
        int pointer = 0
    ) {
        Packet pkt(
            Channel::create("", 0, 1),
            Status(0, "0000"),
            Peering(from, to, subject),
            Transformer(pointer, operators, data)
        );
        return pkt.toString();
    }

    static std::string createData(
        const Channel& channel,
        const Status& status,
        const Peering& peering,
        const Transformer& transformer
    ) {
        return Packet(channel, status, peering, transformer).toString();
    }
};

} // namespace maya