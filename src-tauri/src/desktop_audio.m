// ScreenCaptureKit requires a display filter even for audio-only streams.
// There is no screen output, and only 16 kHz mono samples enter the queue.
#import <Foundation/Foundation.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <CoreMedia/CoreMedia.h>

API_AVAILABLE(macos(13.0))
@interface MangoPlayback : NSObject <SCStreamOutput, SCStreamDelegate>
@property(nonatomic, strong) SCStream *stream;
@property(nonatomic, strong) NSMutableData *pcm;
@property(nonatomic) BOOL failed;
@property(nonatomic) BOOL closed;
@end

@implementation MangoPlayback
- (void)start {
    self.pcm = [NSMutableData data];
    [SCShareableContent getShareableContentWithCompletionHandler:^(SCShareableContent *content, NSError *error) {
        @synchronized (self) {
            if (self.closed) return;
            SCDisplay *display = content.displays.firstObject;
            if (error || !display) { self.failed = YES; return; }
            SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display excludingWindows:@[]];
            SCStreamConfiguration *config = [SCStreamConfiguration new];
            config.capturesAudio = YES;
            config.sampleRate = 16000;
            config.channelCount = 1;
            config.width = 2;
            config.height = 2;
            config.minimumFrameInterval = CMTimeMake(1, 1);
            SCStream *stream = [[SCStream alloc] initWithFilter:filter configuration:config delegate:self];
            dispatch_queue_t queue = dispatch_queue_create("dev.mango.playback", DISPATCH_QUEUE_SERIAL);
            if (![stream addStreamOutput:self type:SCStreamOutputTypeAudio sampleHandlerQueue:queue error:NULL]) {
                self.failed = YES;
                return;
            }
            self.stream = stream;
            [stream startCaptureWithCompletionHandler:^(NSError *err) {
                @synchronized (self) {
                    if (err) self.failed = YES;
                    if (self.closed) [stream stopCaptureWithCompletionHandler:nil];
                }
            }];
        }
    }];
}

- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    @synchronized (self) { self.failed = YES; }
}

- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)sample ofType:(SCStreamOutputType)type {
    if (type != SCStreamOutputTypeAudio || !CMSampleBufferDataIsReady(sample)) return;
    @synchronized (self) {
        if (self.closed || self.failed) return;
        const AudioStreamBasicDescription *format =
            CMAudioFormatDescriptionGetStreamBasicDescription(CMSampleBufferGetFormatDescription(sample));
        CMBlockBufferRef block = CMSampleBufferGetDataBuffer(sample);
        if (!block || !format || format->mChannelsPerFrame != 1 || format->mSampleRate != 16000 ||
            format->mBitsPerChannel != 32 || !(format->mFormatFlags & kAudioFormatFlagIsFloat)) {
            self.failed = YES;
            return;
        }
        size_t bytes = CMBlockBufferGetDataLength(block);
        size_t offset = self.pcm.length;
        if (bytes > 64000 || offset + bytes > 128000 || bytes % sizeof(float)) {
            self.failed = YES;
            return;
        }
        [self.pcm increaseLengthBy:bytes];
        if (CMBlockBufferCopyDataBytes(block, 0, bytes, (char *)self.pcm.mutableBytes + offset)) self.failed = YES;
    }
}
@end

void *mango_playback_start(void) {
    @autoreleasepool {
        if (@available(macOS 13.0, *)) {
            MangoPlayback *session = [MangoPlayback new];
            [session start];
            return (__bridge_retained void *)session;
        }
        return NULL;
    }
}

int mango_playback_read(void *ptr, float *samples, size_t count) {
    @autoreleasepool {
        if (@available(macOS 13.0, *)) {
            MangoPlayback *session = (__bridge MangoPlayback *)ptr;
            @synchronized (session) {
                if (session.failed || session.pcm.length > count * sizeof(float)) return -1;
                int length = (int)(session.pcm.length / sizeof(float));
                [session.pcm getBytes:samples length:session.pcm.length];
                session.pcm.length = 0;
                return length;
            }
        }
        return -1;
    }
}

void mango_playback_stop(void *ptr) {
    @autoreleasepool {
        if (@available(macOS 13.0, *)) {
            MangoPlayback *session = (__bridge_transfer MangoPlayback *)ptr;
            @synchronized (session) {
                session.closed = YES;
                [session.stream stopCaptureWithCompletionHandler:nil];
                session.stream = nil;
            }
        }
    }
}
