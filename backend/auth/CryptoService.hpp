#pragma once
#include <cstddef>
#include <string>

namespace virtusim::auth {

/// Cryptographic primitives backed by libsodium (Argon2id + SHA-256 + CSPRNG).
class CryptoService {
public:
    static void ensureInitialized();

    /// Hashes password with Argon2id (crypto_pwhash_str). Throws on error.
    static std::string hashPassword(const std::string& password);

    /// Constant-time Argon2id password verification against an encoded MCF hash string.
    static bool verifyPassword(const std::string& encodedHash, const std::string& password) noexcept;

    /// Returns a CSPRNG hexadecimal token of 2 * numBytes ASCII characters.
    static std::string randomTokenHex(std::size_t numBytes = 32);

    /// Computes lowercase hex SHA-256 digest of arbitrary input (used for DB session/reset token storage).
    static std::string sha256Hex(const std::string& raw);

    /// Constant-time string comparison via sodium_memcmp.
    static bool constantTimeEqual(const std::string& a, const std::string& b) noexcept;
};

}  // namespace virtusim::auth
