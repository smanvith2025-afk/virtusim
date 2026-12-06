#include "auth/CryptoService.hpp"

#include <sodium.h>

#include <array>
#include <mutex>
#include <stdexcept>
#include <vector>

namespace virtusim::auth {

namespace {
std::once_flag g_sodiumInitFlag;

std::string toHex(const unsigned char* data, std::size_t len) {
    static constexpr char kHex[] = "0123456789abcdef";
    std::string out;
    out.resize(len * 2);
    for (std::size_t i = 0; i < len; ++i) {
        out[i * 2] = kHex[(data[i] >> 4) & 0x0f];
        out[i * 2 + 1] = kHex[data[i] & 0x0f];
    }
    return out;
}
}  // namespace

void CryptoService::ensureInitialized() {
    std::call_once(g_sodiumInitFlag, []() {
        if (sodium_init() < 0) throw std::runtime_error("libsodium initialization failed");
    });
}

std::string CryptoService::hashPassword(const std::string& password) {
    ensureInitialized();
    std::array<char, crypto_pwhash_STRBYTES> out{};
    if (crypto_pwhash_str(out.data(), password.c_str(), password.size(), crypto_pwhash_OPSLIMIT_INTERACTIVE,
                          crypto_pwhash_MEMLIMIT_INTERACTIVE) != 0) {
        throw std::runtime_error("Argon2id password hashing failed (out of memory)");
    }
    return std::string(out.data());
}

bool CryptoService::verifyPassword(const std::string& encodedHash, const std::string& password) noexcept {
    ensureInitialized();
    if (encodedHash.empty() || encodedHash.size() >= crypto_pwhash_STRBYTES) return false;
    return crypto_pwhash_str_verify(encodedHash.c_str(), password.c_str(), password.size()) == 0;
}

std::string CryptoService::randomTokenHex(std::size_t numBytes) {
    ensureInitialized();
    std::vector<unsigned char> buf(numBytes);
    randombytes_buf(buf.data(), buf.size());
    const std::string hex = toHex(buf.data(), buf.size());
    sodium_memzero(buf.data(), buf.size());
    return hex;
}

std::string CryptoService::sha256Hex(const std::string& raw) {
    ensureInitialized();
    std::array<unsigned char, crypto_hash_sha256_BYTES> digest{};
    crypto_hash_sha256(digest.data(), reinterpret_cast<const unsigned char*>(raw.data()), raw.size());
    return toHex(digest.data(), digest.size());
}

bool CryptoService::constantTimeEqual(const std::string& a, const std::string& b) noexcept {
    ensureInitialized();
    if (a.size() != b.size()) return false;
    if (a.empty()) return true;
    return sodium_memcmp(a.data(), b.data(), a.size()) == 0;
}

}  // namespace virtusim::auth
