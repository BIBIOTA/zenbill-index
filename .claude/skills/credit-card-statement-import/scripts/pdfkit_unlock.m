#import <Foundation/Foundation.h>
#import <PDFKit/PDFKit.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) {
            return 64;
        }

        NSData *passwordData = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
        NSString *password = [[NSString alloc] initWithData:passwordData encoding:NSUTF8StringEncoding];
        if (password == nil) {
            return 65;
        }
        password = [password stringByTrimmingCharactersInSet:NSCharacterSet.newlineCharacterSet];

        NSURL *inputURL = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        PDFDocument *document = [[PDFDocument alloc] initWithURL:inputURL];
        if (document == nil) {
            return 66;
        }
        if ([document isLocked] && ![document unlockWithPassword:password]) {
            return 2;
        }

        NSURL *outputURL = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        return [document writeToURL:outputURL] ? 0 : 67;
    }
}
